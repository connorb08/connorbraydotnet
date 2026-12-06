import type { ClusterLocalStorage } from "../resources/storage";
import type { networking } from "@pulumi/kubernetes";
import type { ComponentResourceOptions, Output, Resource } from "@pulumi/pulumi";
import { createTailscaleEgress } from "../network/tailscale-egress";
import { createTailscaleIngress } from "../network/tailscale-ingress";
import { apps, batch, core, rbac } from "@pulumi/kubernetes";
import { all, ComponentResource, Config, output, unsecret } from "@pulumi/pulumi";
import { createNamespace, generatePassword, generateSecret } from "inf-shared/utils";
import { createHash } from "node:crypto";

const portainerImage = "portainer/portainer-ce:2.45.4";
const configureJobImage = "node:22-alpine";
const initialOauthAdminUsername = "connor";

const configureOauthScript = `
const baseUrl = process.env.PORTAINER_URL;
const adminPassword = process.env.PORTAINER_ADMIN_PASSWORD;
const oauthConfig = JSON.parse(process.env.PORTAINER_OAUTH_CONFIG);
const adminUsername = process.env.PORTAINER_OAUTH_ADMIN_USER;

async function waitForPortainer() {
	for (let attempt = 0; attempt < 60; attempt += 1) {
		try {
			const response = await fetch(\`\${baseUrl}/api/system/status\`);
			if (response.ok) {
				return;
			}
		} catch {}
		await new Promise((resolve) => setTimeout(resolve, 2000));
	}
	throw new Error("Timed out waiting for Portainer API.");
}

async function request(path, init = {}) {
	const response = await fetch(\`\${baseUrl}\${path}\`, init);
	if (!response.ok) {
		const body = await response.text();
		throw new Error(\`\${init.method ?? "GET"} \${path} failed (\${response.status}): \${body}\`);
	}
	return response;
}

await waitForPortainer();

const check = await fetch(\`\${baseUrl}/api/users/admin/check\`);
if (check.status === 404) {
	await request("/api/users/admin/init", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ Username: "admin", Password: adminPassword }),
	});
} else if (check.status !== 204) {
	throw new Error(\`Unexpected /api/users/admin/check status: \${check.status}\`);
}

const authResponse = await request("/api/auth", {
	method: "POST",
	headers: { "Content-Type": "application/json" },
	body: JSON.stringify({ username: "admin", password: adminPassword }),
});
const { jwt } = await authResponse.json();
const headers = {
	Authorization: \`Bearer \${jwt}\`,
	"Content-Type": "application/json",
};

await request("/api/settings", {
	method: "PUT",
	headers,
	body: JSON.stringify(oauthConfig),
});

if (adminUsername) {
	const usersResponse = await request("/api/users", { headers });
	const users = await usersResponse.json();
	const existing = users.find((user) => user.Username === adminUsername);
	if (!existing) {
		await request("/api/users", {
			method: "POST",
			headers,
			body: JSON.stringify({ Username: adminUsername, Password: "", Role: 1 }),
		});
	} else if (existing.Role !== 1) {
		await request(\`/api/users/\${existing.Id}\`, {
			method: "PUT",
			headers,
			body: JSON.stringify({ Role: 1 }),
		});
	}
}
`.trim();

export class PortainerApp extends ComponentResource {
	public readonly name = "portainer";
	public readonly clientId = "portainer";
	public readonly clientSecret: Output<string>;
	public readonly adminPassword: Output<string>;
	public readonly url: Output<string>;
	public readonly deployment: apps.v1.Deployment;
	public readonly ingress: networking.v1.Ingress;
	public readonly nasAgentEgress: core.v1.Service;
	public readonly configureJob: batch.v1.Job;

	// oxlint-disable-next-line max-lines-per-function -- Keep the workload, RBAC, and OAuth bootstrap together.
	constructor(
		tailscaleOperator: Resource,
		storage: ClusterLocalStorage,
		authentikUrl: string,
		options?: ComponentResourceOptions,
	) {
		super("connor-bray:infrastructure:cluster:apps:Portainer", "portainer", {}, options);
		const hostname = new Config().require("portainerHostname");
		if (
			hostname.length > 253 ||
			!/^portainer\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.ts\.net$/.test(hostname)
		) {
			throw new Error("Portainer: portainerHostname must be portainer.<tailnet>.ts.net.");
		}
		this.url = output(`https://${hostname}`);
		const namespace = createNamespace(this.name, {}, { parent: this });
		const labels = { app: this.name };
		const [, , adminPassword] = generatePassword("portainer-admin", this);
		const [, , clientSecret] = generateSecret("portainer-oidc", this);
		this.adminPassword = adminPassword;
		this.clientSecret = clientSecret;

		const serviceAccount = new core.v1.ServiceAccount(
			this.name,
			{
				metadata: { name: this.name, namespace: namespace.metadata.name },
			},
			{ parent: this },
		);
		const clusterRoleBinding = new rbac.v1.ClusterRoleBinding(
			this.name,
			{
				metadata: { name: this.name },
				roleRef: {
					apiGroup: "rbac.authorization.k8s.io",
					kind: "ClusterRole",
					name: "cluster-admin",
				},
				subjects: [
					{
						kind: "ServiceAccount",
						name: serviceAccount.metadata.name,
						namespace: namespace.metadata.name,
					},
				],
			},
			{ parent: this },
		);

		const data = new core.v1.PersistentVolumeClaim(
			"portainer-data",
			{
				metadata: { name: "portainer-data", namespace: namespace.metadata.name },
				spec: {
					accessModes: ["ReadWriteOnce"],
					storageClassName: storage.storageClassName,
					resources: { requests: { storage: "5Gi" } },
				},
			},
			{ parent: this, protect: true, dependsOn: [storage.chart] },
		);

		const oauthConfig = all([this.url, clientSecret]).apply(([url, oidcSecret]) =>
			JSON.stringify({
				AuthenticationMethod: 3,
				OAuthSettings: {
					ClientID: this.clientId,
					ClientSecret: oidcSecret,
					AuthorizationURI: `${authentikUrl}/application/o/authorize/`,
					AccessTokenURI: `${authentikUrl}/application/o/token/`,
					ResourceURI: `${authentikUrl}/application/o/userinfo/`,
					RedirectURI: `${url}/`,
					LogoutURI: "",
					UserIdentifier: "preferred_username",
					Scopes: "openid profile email",
					OAuthAutoCreateUsers: true,
					SSO: true,
					DefaultTeamID: 0,
				},
			}),
		);

		const credentials = new core.v1.Secret(
			"portainer-credentials",
			{
				metadata: { name: "portainer-credentials", namespace: namespace.metadata.name },
				stringData: {
					"admin-password": adminPassword,
					"oauth-config.json": oauthConfig,
				},
			},
			{ parent: this, additionalSecretOutputs: ["data", "stringData"] },
		);

		const service = new core.v1.Service(
			this.name,
			{
				metadata: { name: this.name, namespace: namespace.metadata.name },
				spec: {
					type: "ClusterIP",
					selector: labels,
					ports: [
						{ name: "http", port: 9000, targetPort: "http" },
						{ name: "https", port: 9443, targetPort: "https" },
						{ name: "edge", port: 8000, targetPort: "edge" },
					],
				},
			},
			{ parent: this },
		);

		this.ingress = createTailscaleIngress(
			this.name,
			{
				hostname: "portainer",
				tags: ["tag:portainer"],
				metadata: { name: this.name, namespace: namespace.metadata.name },
				service: { name: service.metadata.name, port: { name: "http" } },
			},
			tailscaleOperator,
			{ parent: this },
		);

		this.nasAgentEgress = createTailscaleEgress(
			"nas-portainer-agent",
			{
				tailnetFqdn: hostname.replace(/^portainer\./, "nas."),
				tags: ["tag:portainer"],
				metadata: { name: "nas-portainer-agent", namespace: namespace.metadata.name },
			},
			tailscaleOperator,
			{ parent: this },
		);

		this.deployment = new apps.v1.Deployment(
			this.name,
			{
				metadata: { name: this.name, namespace: namespace.metadata.name },
				spec: {
					replicas: 1,
					strategy: { type: "Recreate" },
					selector: { matchLabels: labels },
					template: {
						metadata: { labels },
						spec: {
							serviceAccountName: serviceAccount.metadata.name,
							securityContext: {
								runAsNonRoot: true,
								runAsUser: 1000,
								runAsGroup: 1000,
								fsGroup: 1000,
								seccompProfile: { type: "RuntimeDefault" },
							},
							containers: [
								{
									name: this.name,
									image: portainerImage,
									args: [
										"--http-enabled",
										"--no-analytics",
										"--admin-password-file",
										"/run/secrets/portainer/admin-password",
									],
									ports: [
										{ name: "http", containerPort: 9000 },
										{ name: "https", containerPort: 9443 },
										{ name: "edge", containerPort: 8000 },
									],
									securityContext: {
										allowPrivilegeEscalation: false,
										capabilities: { drop: ["ALL"] },
									},
									resources: {
										requests: { cpu: "100m", memory: "128Mi" },
										limits: { cpu: "500m", memory: "512Mi" },
									},
									startupProbe: {
										httpGet: { path: "/api/system/status", port: "http" },
										periodSeconds: 5,
										failureThreshold: 60,
									},
									readinessProbe: {
										httpGet: { path: "/api/system/status", port: "http" },
									},
									livenessProbe: {
										httpGet: { path: "/api/system/status", port: "http" },
										periodSeconds: 30,
									},
									volumeMounts: [
										{ name: "data", mountPath: "/data" },
										{
											name: "credentials",
											mountPath: "/run/secrets/portainer",
											readOnly: true,
										},
										{ name: "tmp", mountPath: "/tmp" },
									],
								},
							],
							volumes: [
								{
									name: "data",
									persistentVolumeClaim: { claimName: data.metadata.name },
								},
								{
									name: "credentials",
									secret: {
										secretName: credentials.metadata.name,
										items: [{ key: "admin-password", path: "admin-password" }],
									},
								},
								{ name: "tmp", emptyDir: {} },
							],
						},
					},
				},
			},
			{ parent: this, dependsOn: [clusterRoleBinding] },
		);

		const oauthConfigChecksum = unsecret(
			oauthConfig.apply((value) =>
				createHash("sha256")
					.update(`${value}:${initialOauthAdminUsername}`)
					.digest("hex"),
			),
		);

		this.configureJob = new batch.v1.Job(
			"portainer-configure-oauth",
			{
				metadata: {
					name: oauthConfigChecksum.apply(
						(hash) => `portainer-configure-oauth-${hash.slice(0, 8)}`,
					),
					namespace: namespace.metadata.name,
				},
				spec: {
					backoffLimit: 3,
					template: {
						metadata: {
							annotations: {
								"checksum/oauth-config": oauthConfigChecksum,
							},
						},
						spec: {
							restartPolicy: "OnFailure",
							automountServiceAccountToken: false,
							securityContext: {
								runAsNonRoot: true,
								runAsUser: 1000,
								runAsGroup: 1000,
								seccompProfile: { type: "RuntimeDefault" },
							},
							containers: [
								{
									name: "configure-oauth",
									image: configureJobImage,
									command: ["node", "-e", configureOauthScript],
									env: [
										{
											name: "PORTAINER_URL",
											value: "http://portainer:9000",
										},
										{
											name: "PORTAINER_ADMIN_PASSWORD",
											valueFrom: {
												secretKeyRef: {
													name: credentials.metadata.name,
													key: "admin-password",
												},
											},
										},
										{
											name: "PORTAINER_OAUTH_CONFIG",
											valueFrom: {
												secretKeyRef: {
													name: credentials.metadata.name,
													key: "oauth-config.json",
												},
											},
										},
										{
											name: "PORTAINER_OAUTH_ADMIN_USER",
											value: initialOauthAdminUsername,
										},
									],
									securityContext: {
										allowPrivilegeEscalation: false,
										readOnlyRootFilesystem: true,
										capabilities: { drop: ["ALL"] },
									},
									resources: {
										requests: { cpu: "50m", memory: "64Mi" },
										limits: { cpu: "200m", memory: "128Mi" },
									},
								},
							],
						},
					},
				},
			},
			{
				parent: this,
				deleteBeforeReplace: true,
				dependsOn: [this.deployment, service],
			},
		);

		this.registerOutputs({
			url: this.url,
			adminPassword: this.adminPassword,
		});
	}
}
