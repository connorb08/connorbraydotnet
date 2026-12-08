import type { ClusterGateway } from "../network/gateway";
import type { ClusterLocalStorage } from "../resources/storage";
import type { NetbirdHost } from "./netbird";
import type { NetbirdIngress } from "./netbird-ingress";
import type { ComponentResourceOptions, Output } from "@pulumi/pulumi";
import { createTailscaleEgress } from "../network/tailscale-egress";
import { apiextensions, apps, core } from "@pulumi/kubernetes";
import { ComponentResource, Config } from "@pulumi/pulumi";
import { requireCredential } from "inf-shared/config";

const appName = "netbird-reverse-proxy";

export class NetbirdProxy extends ComponentResource {
	public readonly deployment: apps.v1.Deployment;
	public readonly service: core.v1.Service;
	public readonly tailnetEgress: core.v1.Service;
	public readonly tailnetEgressTarget: core.v1.Service;
	public readonly route: apiextensions.CustomResource;
	public readonly customDomainRoute: apiextensions.CustomResource;
	public readonly domain: Output<string>;

	constructor(
		netbird: NetbirdHost,
		netbirdIngress: NetbirdIngress,
		storage: ClusterLocalStorage,
		gateway: ClusterGateway,
		options?: ComponentResourceOptions,
	) {
		super("connor-bray:infrastructure:cluster:apps:NetbirdProxy", appName, {}, options);

		const config = new Config();
		const token = requireCredential(config, "netbirdProxyToken", "NetBird Proxy");
		this.domain = gateway.netbirdProxyDomain;
		const labels = { app: appName };

		const tokenSecret = new core.v1.Secret(
			`${appName}-token`,
			{
				metadata: {
					name: `${appName}-token`,
					namespace: netbird.namespaceName,
				},
				stringData: { token },
			},
			{
				dependsOn: [netbird.chart],
				parent: this,
				additionalSecretOutputs: ["data", "stringData"],
			},
		);

		const certsVolume = new core.v1.PersistentVolumeClaim(
			`${appName}-certs`,
			{
				metadata: {
					name: `${appName}-certs`,
					namespace: netbird.namespaceName,
				},
				spec: {
					accessModes: ["ReadWriteOnce"],
					storageClassName: storage.storageClassName,
					resources: { requests: { storage: "1Gi" } },
				},
			},
			{ dependsOn: [netbird.chart, storage.chart], parent: this },
		);

		// netbird-server advertises signal and relay at netbird.hostname, a ts.net name
		// only the tailnet can resolve or route, and only the Tailscale ingress holds a
		// certificate for it. The embedded client verifies that certificate, so the pod
		// reaches the ingress through a Tailscale egress proxy instead.
		this.tailnetEgress = createTailscaleEgress(
			`${appName}-tailnet`,
			{
				tailnetFqdn: netbird.hostname,
				tags: ["tag:netbird"],
				metadata: { name: `${appName}-tailnet`, namespace: netbird.namespaceName },
			},
			netbirdIngress.tailscaleOperator,
			{ dependsOn: [netbirdIngress.ingress], parent: this },
		);

		// The operator fronts egress pods with a headless Service, but hostAliases needs a
		// stable IP. Egress pods carry `app: <ExternalName Service UID>` and DNAT whatever
		// reaches their pod IP to the tailnet target.
		this.tailnetEgressTarget = new core.v1.Service(
			`${appName}-tailnet-target`,
			{
				metadata: { name: `${appName}-tailnet`, namespace: "tailscale" },
				spec: {
					type: "ClusterIP",
					selector: { app: this.tailnetEgress.metadata.uid },
					ports: [{ name: "https", port: 443, targetPort: 443 }],
				},
			},
			{ dependsOn: [this.tailnetEgress], parent: this },
		);

		this.deployment = new apps.v1.Deployment(
			appName,
			{
				metadata: {
					name: appName,
					namespace: netbird.namespaceName,
					labels,
				},
				spec: {
					replicas: 1,
					strategy: { type: "Recreate" },
					selector: { matchLabels: labels },
					template: {
						metadata: { labels },
						spec: {
							hostAliases: [
								{
									ip: this.tailnetEgressTarget.spec.clusterIP,
									hostnames: [netbird.hostname],
								},
							],
							containers: [
								{
									name: "reverse-proxy",
									image: "netbirdio/reverse-proxy:0.83.1",
									ports: [{ name: "https", containerPort: 443 }],
									env: [
										{ name: "NB_PROXY_CERTIFICATE_DIRECTORY", value: "/certs" },
										{ name: "NB_PROXY_ALLOW_INSECURE", value: "true" },
										{
											name: "NB_PROXY_MANAGEMENT_ADDRESS",
											value: "http://netbird-server:80",
										},
										{ name: "NB_PROXY_ACME_CERTIFICATES", value: "true" },
										{ name: "NB_PROXY_ACME_CHALLENGE_TYPE", value: "tls-alpn-01" },
										{ name: "NB_PROXY_DOMAIN", value: this.domain },
										{ name: "NB_PROXY_LOG_LEVEL", value: "info" },
										{
											name: "NB_PROXY_TOKEN",
											valueFrom: {
												secretKeyRef: {
													name: tokenSecret.metadata.name,
													key: "token",
												},
											},
										},
										{ name: "NB_PROXY_PRIVATE", value: "true" },
										{ name: "NB_PROXY_ADDRESS", value: ":443" },
									],
									volumeMounts: [{ name: "certs", mountPath: "/certs" }],
								},
							],
							volumes: [
								{
									name: "certs",
									persistentVolumeClaim: {
										claimName: certsVolume.metadata.name,
									},
								},
							],
						},
					},
				},
			},
			{
				dependsOn: [netbird.chart, tokenSecret, certsVolume, this.tailnetEgressTarget],
				parent: this,
			},
		);

		this.service = new core.v1.Service(
			appName,
			{
				metadata: {
					name: appName,
					namespace: netbird.namespaceName,
					labels,
				},
				spec: {
					type: "ClusterIP",
					selector: labels,
					ports: [{ name: "https", port: 443, targetPort: 443 }],
				},
			},
			{ dependsOn: [this.deployment], parent: this },
		);

		this.route = new apiextensions.CustomResource(
			`${appName}-tls-route`,
			{
				apiVersion: "gateway.networking.k8s.io/v1",
				kind: "TLSRoute",
				metadata: {
					name: appName,
					namespace: netbird.namespaceName,
				},
				spec: {
					parentRefs: [
						{
							name: gateway.name,
							namespace: gateway.namespaceName,
							sectionName: gateway.netbirdProxyListenerName,
						},
					],
					hostnames: [this.domain.apply((domain) => `*.${domain}`)],
					rules: [
						{
							backendRefs: [
								{
									name: this.service.metadata.name,
									port: 443,
								},
							],
						},
					],
				},
			},
			{ dependsOn: [this.service, gateway.gateway], parent: this },
		);

		this.customDomainRoute = new apiextensions.CustomResource(
			`${appName}-bray-tls-route`,
			{
				apiVersion: "gateway.networking.k8s.io/v1",
				kind: "TLSRoute",
				metadata: {
					name: `${appName}-bray`,
					namespace: netbird.namespaceName,
				},
				spec: {
					parentRefs: [
						{
							name: gateway.name,
							namespace: gateway.namespaceName,
							sectionName: gateway.netbirdCustomDomainListenerName,
						},
					],
					hostnames: [gateway.brayDomainName.apply((domain) => `*.${domain}`)],
					rules: [
						{
							backendRefs: [
								{
									name: this.service.metadata.name,
									port: 443,
								},
							],
						},
					],
				},
			},
			{ dependsOn: [this.service, gateway.gateway], parent: this },
		);

		this.registerOutputs({ domain: this.domain });
	}
}
