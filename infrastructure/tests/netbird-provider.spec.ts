import type { MockResourceArgs } from "@pulumi/pulumi/runtime";
import { resolveOutput } from "./mock-runtime";
import { isSecret, runtime } from "@pulumi/pulumi";
import { expect, test } from "bun:test";

// oxlint-disable-next-line max-lines-per-function
test("manages Authentik OIDC, int.bray.sh DNS zone, bray.sh custom domain, networks, groups, and policies", async () => {
	const resources: MockResourceArgs[] = [];
	await runtime.setMocks(
		{
			newResource: (args) => {
				resources.push(args);
				const state = { ...args.inputs };
				if (args.type === "pulumi:pulumi:StackReference") {
					if (args.inputs.name === "organization/cluster/dev") {
						state.outputs = {
							netbirdUrl: "https://netbird.example-tailnet.ts.net",
							brayDomainName: "bray.sh",
							netbirdProxyDomain: "pxy.bray.sh",
						};
						state.secretOutputNames = [];
					} else if (args.inputs.name === "organization/authentik/dev") {
						state.outputs = {
							netbirdOidcClientId: "netbird",
							netbirdOidcClientSecret: "test-client-secret",
							netbirdOidcIssuer: "https://identity.example.com/application/o/netbird/",
						};
						state.secretOutputNames = ["netbirdOidcClientSecret"];
					} else {
						throw new Error(`Unexpected stack reference: ${args.inputs.name}`);
					}
				}
				if (args.type === "netbird:index/reverseProxyDomain:ReverseProxyDomain") {
					state.type = "custom";
					state.validated = true;
				}
				return { id: args.name, state };
			},
			call: (args) => {
				if (args.token === "netbird:index/getGroup:getGroup") {
					const synced: Record<string, { id: string; issued: string }> = {
						All: { id: "group-all", issued: "api" },
						// Created by sign-in sync from Authentik's group of the same name.
						"Jellyfin Users": { id: "group-jellyfin-users", issued: "jwt" },
					};
					const group = synced[String(args.inputs.name)];
					if (!group) {
						throw new Error(`Unexpected group lookup: ${args.inputs.name}`);
					}
					return { ...group, name: args.inputs.name, peers: [], resources: [] };
				}
				return args.inputs;
			},
		},
		"netbird",
		"test",
		false,
	);
	runtime.setAllConfig({ "app:netbirdApiToken": "test-admin-pat" }, [
		"app:netbirdApiToken",
	]);
	try {
		await runtime.runInPulumiStack(async () => {
			const app = await import("../apps/netbird/src/index");
			expect(await isSecret(app.authentikRedirectUrl)).toBe(false);
			expect(await resolveOutput(app.authentikRedirectUrl)).toBe(
				"https://netbird.example-tailnet.ts.net/oauth2/callback",
			);
			expect(await resolveOutput(app.internalDnsDomain)).toBe("int.bray.sh");
			expect(await resolveOutput(app.customProxyDomain)).toBe("bray.sh");
			return {};
		});
	} finally {
		await runtime.disconnect();
	}

	const provider = resources.find(
		(resource) => resource.type === "pulumi:providers:netbird",
	);
	expect(provider?.inputs.managementUrl).toBe("https://netbird.example-tailnet.ts.net");
	expect(
		resources.filter((resource) => resource.type === "pulumi:providers:netbird"),
	).toHaveLength(1);

	const connector = resources.find(
		(resource) => resource.type === "netbird:index/identityProvider:IdentityProvider",
	);
	expect(connector?.provider).toContain("::netbird::");
	expect(connector?.inputs).toMatchObject({
		name: "Authentik",
		type: "oidc",
		clientId: "netbird",
		issuer: "https://identity.example.com/application/o/netbird/",
	});

	const dnsZone = resources.find(
		(resource) => resource.type === "netbird:index/dnsZone:DnsZone",
	);
	expect(dnsZone?.inputs).toMatchObject({
		name: "int.bray.sh",
		domain: "int.bray.sh",
		enabled: true,
		enableSearchDomain: true,
		distributionGroups: ["group-all"],
	});

	const proxyDomain = resources.find(
		(resource) => resource.type === "netbird:index/reverseProxyDomain:ReverseProxyDomain",
	);
	expect(proxyDomain?.inputs).toMatchObject({
		domain: "bray.sh",
		targetCluster: "pxy.bray.sh",
	});

	const accountSettings = resources.find(
		(resource) => resource.type === "netbird:index/accountSettings:AccountSettings",
	);
	expect(accountSettings?.inputs).toMatchObject({
		jwtGroupsEnabled: true,
		jwtGroupsClaimName: "groups",
		groupsPropagationEnabled: true,
	});

	const groupNames = resources
		.filter((resource) => resource.type === "netbird:index/group:Group")
		.map((resource) => resource.inputs.name);
	expect(groupNames).toEqual([
		"Admins",
		"Homelab Users",
		"Homelab Routers",
		"Media Servers",
		"Homelab Servers",
	]);

	const networks = resources
		.filter((resource) => resource.type === "netbird:index/network:Network")
		.map((resource) => resource.inputs.name);
	expect(networks).toEqual(["Media", "Homelab"]);

	const jellyfinResource = resources.find(
		(resource) => resource.type === "netbird:index/networkResource:NetworkResource",
	);
	expect(jellyfinResource?.inputs).toMatchObject({
		networkId: "media",
		name: "Jellyfin",
		address: "jellyfin.int.bray.sh",
		groups: ["media-servers"],
		enabled: false,
	});

	const jellyfinPolicy = resources.find(
		(resource) =>
			resource.type === "netbird:index/policy:Policy" &&
			resource.name === "jellyfin-access",
	);
	expect(jellyfinPolicy?.inputs).toMatchObject({
		name: "Jellyfin Access",
		enabled: true,
		rules: [
			expect.objectContaining({
				action: "accept",
				bidirectional: false,
				protocol: "tcp",
				ports: ["8096", "8920"],
				sources: ["admins", "group-jellyfin-users"],
				destinations: ["media-servers"],
			}),
		],
	});
});
