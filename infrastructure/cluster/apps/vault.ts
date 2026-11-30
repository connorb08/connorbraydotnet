import type { ClusterLocalStorage } from "#storage";
import type {
	ComponentResourceOptions,
	Output,
	Resource,
	ResourceTransformArgs,
	ResourceTransformResult,
} from "@pulumi/pulumi";
import type * as Oracle from "inf-oracle";
import { createTailscaleIngress } from "../network/tailscale-ingress";
import { core, helm } from "@pulumi/kubernetes";
import { ComponentResource, interpolate, secret } from "@pulumi/pulumi";
import { PrivateKey, SelfSignedCert } from "@pulumi/tls";
import { StackRef } from "inf-shared/stack-ref";
import { addPodTlsChecksum } from "inf-shared/transforms";
import { createHash } from "node:crypto";

const appName = "vault";

export class VaultApp extends ComponentResource {
	public readonly namespaceName: Output<string>;
	public readonly chart: helm.v4.Chart;
	public readonly internalCaCert: Output<string>;
	public readonly name: string = appName;

	// oxlint-disable-next-line max-lines-per-function -- Keep the chart configuration together.
	constructor(
		tailscaleOperator: Resource,
		storage: ClusterLocalStorage,
		options?: ComponentResourceOptions,
	) {
		super("connor-bray:infrastructure:cluster:apps:Vault", appName, {}, options);

		const namespace = new core.v1.Namespace(
			"vault",
			{ metadata: { name: "vault" } },
			{ parent: this },
		);
		const { privateKey, certificate } = createInternalTls(this);
		const tlsSecret = new core.v1.Secret(
			"vault-internal-tls",
			{
				metadata: {
					name: "vault-internal-tls",
					namespace: namespace.metadata.name,
				},
				type: "kubernetes.io/tls",
				stringData: {
					"tls.crt": certificate.certPem,
					"tls.key": secret(privateKey.privateKeyPem),
					"ca.crt": certificate.certPem,
				},
			},
			{ additionalSecretOutputs: ["data", "stringData"], parent: this },
		);
		// Auto-unseal with OCI KMS; Vault authenticates as the node's instance principal.
		const oracle = StackRef<typeof Oracle>("oracle", undefined, {
			parent: this,
		});
		const unsealKeyId = oracle.requireOutput("vaultUnsealKeyId");
		const unsealCryptoEndpoint = oracle.requireOutput("vaultUnsealCryptoEndpoint");
		const unsealManagementEndpoint = oracle.requireOutput(
			"vaultUnsealManagementEndpoint",
		);
		const tlsChecksum = certificate.certPem.apply((pem) =>
			createHash("sha256").update(pem, "utf8").digest("hex").toUpperCase(),
		);
		this.chart = new helm.v4.Chart(
			"vault",
			{
				name: "vault",
				chart: "vault",
				version: "0.35.0",
				namespace: namespace.metadata.name,
				repositoryOpts: { repo: "https://helm.releases.hashicorp.com" },
				values: {
					global: { tlsDisable: false },
					injector: {
						// Single node + required pod anti-affinity: replace the pod instead of surging.
						strategy: {
							type: "RollingUpdate",
							rollingUpdate: { maxSurge: 0, maxUnavailable: 1 },
						},
					},
					server: {
						dataStorage: {
							enabled: true,
							size: "10Gi",
						},
						volumes: [
							{
								name: "internal-tls",
								secret: { secretName: "vault-internal-tls" },
							},
						],
						volumeMounts: [
							{
								name: "internal-tls",
								mountPath: "/vault/userconfig/internal-tls",
								readOnly: true,
							},
						],
						extraEnvironmentVars: {
							VAULT_CACERT: "/vault/userconfig/internal-tls/ca.crt",
						},
						ha: {
							enabled: true,
							replicas: 1,
							apiAddr: "https://vault.vault.svc:8200",
							disruptionBudget: { enabled: false },
							raft: {
								enabled: true,
								setNodeId: true,
								config: interpolate`ui = true
listener "tcp" {
  address = "[::]:8200"
  cluster_address = "[::]:8201"
  tls_disable = 0
  tls_cert_file = "/vault/userconfig/internal-tls/tls.crt"
  tls_key_file = "/vault/userconfig/internal-tls/tls.key"
}
storage "raft" {
  path = "/vault/data"
}
seal "ocikms" {
  key_id              = "${unsealKeyId}"
  crypto_endpoint     = "${unsealCryptoEndpoint}"
  management_endpoint = "${unsealManagementEndpoint}"
  auth_type_api_key   = "false"
}
disable_mlock = true`,
							},
						},
					},
					ui: {
						enabled: true,
						serviceType: "ClusterIP",
						externalPort: 443,
						targetPort: 8200,
						annotations: { "tailscale.com/tags": "tag:vault" },
					},
				},
			},
			{
				dependsOn: [tlsSecret, storage.chart],
				transforms: [(args) => addTlsChecksum(args, tlsChecksum)],
				parent: this,
			},
		);
		const _ingress = createTailscaleIngress(
			"vault-ingress",
			{
				hostname: "vault",
				tags: ["tag:vault"],
				metadata: {
					name: "vault-secure-access",
					namespace: namespace.metadata.name,
				},
				service: { name: "vault-ui", port: { number: 443 } },
			},
			tailscaleOperator,
			{ dependsOn: [this.chart], parent: this },
		);

		this.namespaceName = namespace.metadata.name;
		this.internalCaCert = certificate.certPem;
		this.registerOutputs({
			namespaceName: this.namespaceName,
			internalCaCert: this.internalCaCert,
		});
	}
}

function addTlsChecksum(
	args: ResourceTransformArgs,
	checksum: Output<string>,
): ResourceTransformResult | undefined {
	if (args.type !== "kubernetes:apps/v1:StatefulSet") {
		return undefined;
	}
	return addPodTlsChecksum(
		args,
		checksum,
		"Vault StatefulSet is missing its pod template metadata or has invalid annotations.",
	);
}

function createInternalTls(parent: Resource) {
	const privateKey = new PrivateKey(
		"vault-internal-tls-key",
		{ algorithm: "RSA", rsaBits: 2048 },
		{ parent },
	);
	const certificate = new SelfSignedCert(
		"vault-internal-tls-cert",
		{
			privateKeyPem: secret(privateKey.privateKeyPem),
			subject: { commonName: "vault.vault.svc" },
			dnsNames: [
				"localhost",
				"vault",
				"vault.vault",
				"vault.vault.svc",
				"vault.vault.svc.cluster.local",
				"vault-ui",
				"vault-ui.vault",
				"vault-ui.vault.svc",
				"vault-ui.vault.svc.cluster.local",
				"vault-internal",
				"vault-internal.vault",
				"vault-internal.vault.svc",
				"vault-internal.vault.svc.cluster.local",
				"*.vault-internal.vault.svc",
				"*.vault-internal.vault.svc.cluster.local",
			],
			ipAddresses: ["127.0.0.1", "::1"],
			allowedUses: ["key_encipherment", "digital_signature", "server_auth"],
			validityPeriodHours: 8760,
			earlyRenewalHours: 720,
		},
		{ parent },
	);
	return { privateKey, certificate };
}
