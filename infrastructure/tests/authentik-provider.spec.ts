import type { ResourceTransformationArgs } from "@pulumi/pulumi";
import type { MockResourceArgs } from "@pulumi/pulumi/runtime";
import { isSecret, runtime } from "@pulumi/pulumi";
import { beforeAll, expect, test } from "bun:test";

const resources: MockResourceArgs[] = [];
const registrations: ResourceTransformationArgs[] = [];

beforeAll(async () => {
	await runtime.setMocks(
		{
			newResource: (args) => {
				resources.push(args);
				const state = { ...args.inputs };
				if (args.type === "pulumi:pulumi:StackReference") {
					state.outputs = {
						authentikUrl: "https://identity.example.com",
						netbirdUrl: "https://netbird.example-tailnet.ts.net",
						vikunjaUrl: "https://todo.example-tailnet.ts.net",
						vikunjaOidcClientId: "vikunja",
						vikunjaOidcClientSecret: "test-vikunja-secret",
					};
					state.secretOutputNames = ["vikunjaOidcClientSecret"];
				}
				if (args.type === "authentik:index/application:Application") {
					state.uuid = `${args.name}-uuid`;
				}
				if (args.type === "authentik:index/flow:Flow") {
					// The provider reports the slug as both `id` and `flowId`.
					state.flowId = args.inputs.slug;
				}
				if (args.type === "authentik:index/group:Group") {
					state.groupId = `${args.name}-group`;
				}
				if (args.type === "authentik:index/user:User") {
					state.userId = args.name === "connor.bray" ? "7" : "8";
				}
				if (args.type === "random:index/randomBytes:RandomBytes") {
					state.base64 = "test-netbird-secret";
				}
				return {
					id:
						args.type === "authentik:index/providerOauth2:ProviderOauth2"
							? "42"
							: args.name,
					state,
				};
			},
			call: (args) => {
				expect(args.provider).toContain("::provider::");
				if (args.token === "authentik:index/getFlow:getFlow") {
					return { ...args.inputs, id: `${args.inputs.slug}-uuid` };
				}
				if (
					args.token === "authentik:index/getCertificateKeyPair:getCertificateKeyPair"
				) {
					return { ...args.inputs, id: "signing-key" };
				}
				if (
					args.token ===
					"authentik:index/getPropertyMappingProviderScope:getPropertyMappingProviderScope"
				) {
					return { ...args.inputs, id: args.inputs.managed };
				}
				if (
					args.token === "authentik:index/getStage:getStage" ||
					args.token === "authentik:index/getPolicyExpression:getPolicyExpression"
				) {
					return { ...args.inputs, id: `${args.inputs.name}-id` };
				}
				throw new Error(`Unexpected Authentik lookup: ${args.token}`);
			},
		},
		"authentik",
		"test",
		false,
	);
	runtime.setAllConfig(
		{
			"app:authentikApiKey": "test-api-key",
			"app:vaultUrl": "https://vault.example-tailnet.ts.net/",
		},
		["app:authentikApiKey"],
	);

	try {
		await runtime.runInPulumiStack(async () => {
			runtime.registerStackTransformation((args) => {
				registrations.push(args);
			});
			await import("../apps/authentik/index");
			const { container } = await import("../apps/authentik/src/container");
			expect(await isSecret(container.cradle.netbird.clientSecret)).toBe(true);
			expect(await isSecret(container.cradle.vault.clientSecret)).toBe(true);
			const component = registrations.find(
				(args) => args.type === "connor-bray:infrastructure:cluster:apps:authentik:Users",
			);
			expect(component).toBeDefined();
			expect(component?.opts.parent).toBe(container.cradle.root);
			for (const user of registrations.filter(
				(args) => args.type === "authentik:index/user:User",
			)) {
				expect(user.opts.parent).toBe(component?.resource);
				expect(user.opts.provider).toBe(container.cradle.provider);
			}
			return {};
		});
	} finally {
		await runtime.disconnect();
	}
});

test("Authentik users use the explicit provider configured from application secrets", () => {
	const providers = resources.filter(
		(resource) => resource.type === "pulumi:providers:authentik",
	);
	expect(providers).toHaveLength(1);
	expect(providers[0]?.name).toBe("provider");
	expect(providers[0]?.inputs.url).toBe("https://identity.example.com");

	const users = resources.filter(
		(resource) => resource.type === "authentik:index/user:User",
	);
	expect(users).toHaveLength(2);
	for (const user of users) {
		expect(user.provider).toContain("::provider::");
	}
});

test("Vault uses a confidential OIDC application with UI and CLI callbacks, limited to the Vault Users group", () => {
	const oauth = resources.find(
		(resource) =>
			resource.type === "authentik:index/providerOauth2:ProviderOauth2" &&
			resource.name === "vault",
	);
	expect(oauth?.provider).toContain("::provider::");
	expect(oauth?.inputs).toMatchObject({
		clientId: "vault",
		clientType: "confidential",
		grantTypes: ["authorization_code", "refresh_token"],
		allowedRedirectUris: [
			{
				matching_mode: "strict",
				redirect_uri_type: "authorization",
				url: "https://vault.example-tailnet.ts.net/ui/vault/auth/oidc/oidc/callback",
			},
			{
				matching_mode: "strict",
				redirect_uri_type: "authorization",
				url: "http://localhost:8250/oidc/callback",
			},
		],
	});
	expect(
		resources.find(
			(resource) =>
				resource.type === "authentik:index/application:Application" &&
				resource.name === "vault",
		)?.inputs,
	).toMatchObject({
		slug: "vault",
		metaLaunchUrl: "https://vault.example-tailnet.ts.net",
		metaIcon: "https://connorbray.net/icons/apps/vault.svg",
		protocolProvider: 42,
	});
	const groups = resources.filter(
		(resource) => resource.type === "authentik:index/group:Group",
	);
	expect(groups.map((group) => group.inputs)).toEqual([
		{ name: "Vault Users", users: [7] },
		{ name: "Vault Admins", users: [7] },
	]);
	expect(
		resources.find(
			(resource) =>
				resource.type === "authentik:index/policyBinding:PolicyBinding" &&
				resource.name === "vault-users",
		)?.inputs,
	).toEqual({ target: "vault-uuid", group: "vault-users-group", order: 0 });
});

test("the Connor Bray brand serves the Authentik hostname with a dark theme and custom CSS", () => {
	const brand = resources.find(
		(resource) => resource.type === "authentik:index/brand:Brand",
	);
	expect(brand?.provider).toContain("::provider::");
	expect(brand?.inputs).toMatchObject({
		domain: "identity.example.com",
		default: false,
		brandingTitle: "Connor Bray",
		brandingLogo: "https://connorbray.net/logo.png",
		brandingFavicon: "https://connorbray.net/favicon.ico",
	});
	expect(JSON.parse(String(brand?.inputs.attributes))).toEqual({
		settings: { theme: { base: "dark" } },
	});
	expect(brand?.inputs.brandingCustomCss).toContain("--pf-global--primary-color--100");
});

test("the brand signs in through a titled copy of the default authentication flow", () => {
	const flow = resources.find(
		(resource) => resource.type === "authentik:index/flow:Flow",
	);
	expect(flow?.inputs).toMatchObject({
		slug: "sign-in",
		title: "Sign in",
		designation: "authentication",
	});
	expect(
		resources.find((resource) => resource.type === "authentik:index/brand:Brand")?.inputs
			.flowAuthentication,
	).toBe("sign-in-uuid");
	const bindings = resources
		.filter(
			(resource) =>
				resource.type === "authentik:index/flowStageBinding:FlowStageBinding" &&
				resource.name.startsWith("sign-in-"),
		)
		.map((resource) => [resource.inputs.order, resource.inputs.stage]);
	expect(
		resources
			.filter(
				(resource) =>
					resource.type === "authentik:index/flowStageBinding:FlowStageBinding" &&
					resource.name.startsWith("sign-in-"),
			)
			.every((resource) => resource.inputs.target === "sign-in-uuid"),
	).toBe(true);
	expect(bindings).toEqual([
		[10, "default-authentication-identification-id"],
		[20, "default-authentication-password-id"],
		[30, "default-authentication-mfa-validation-id"],
		[100, "default-authentication-login-id"],
	]);
	const skips = resources
		.filter(
			(resource) =>
				resource.type === "authentik:index/policyBinding:PolicyBinding" &&
				resource.name.startsWith("sign-in-"),
		)
		.map((resource) => [resource.inputs.target, resource.inputs.failureResult]);
	expect(skips).toEqual([
		["sign-in-password", true],
		["sign-in-mfa", true],
	]);
});

test("OIDC providers use authorization and logout flows without the %(app)s placeholder", () => {
	const flows = resources.filter(
		(resource) => resource.type === "authentik:index/flow:Flow",
	);
	for (const flow of flows) {
		expect(String(flow.inputs.title)).not.toContain("%(");
	}
	expect(flows.find((flow) => flow.name === "authorize")?.inputs).toMatchObject({
		slug: "authorize",
		designation: "authorization",
		authentication: "require_authenticated",
	});
	expect(flows.find((flow) => flow.name === "signed-out")?.inputs).toMatchObject({
		slug: "signed-out",
		designation: "invalidation",
	});
	expect(
		resources.find((resource) => resource.name === "authorize-consent")?.inputs,
	).toMatchObject({
		target: "authorize-uuid",
		stage: "default-provider-authorization-consent-id",
		order: 0,
	});
	const providers = resources.filter(
		(resource) => resource.type === "authentik:index/providerOauth2:ProviderOauth2",
	);
	expect(providers.map((provider) => provider.name).toSorted()).toEqual([
		"netbird",
		"vault",
		"vikunja",
	]);
	for (const provider of providers) {
		expect(provider.inputs).toMatchObject({
			authorizationFlow: "authorize-uuid",
			invalidationFlow: "signed-out-uuid",
		});
	}
});

test("NetBird uses signed OIDC claims and only allows callbacks on its configured origin", () => {
	const netbird = resources.find(
		(resource) =>
			resource.type === "authentik:index/providerOauth2:ProviderOauth2" &&
			resource.name === "netbird",
	);
	expect(netbird?.inputs).toMatchObject({
		clientId: "netbird",
		clientType: "confidential",
		grantTypes: ["authorization_code", "refresh_token"],
		signingKey: "signing-key",
		includeClaimsInIdToken: true,
	});
	expect(netbird?.inputs.allowedRedirectUris).toEqual([
		{
			matching_mode: "strict",
			redirect_uri_type: "authorization",
			url: "https://netbird.example-tailnet.ts.net/oauth2/callback",
		},
		{
			matching_mode: "strict",
			redirect_uri_type: "authorization",
			url: "https://netbird.example-tailnet.ts.net/oauth2/logout/callback",
		},
	]);
});

test("Vikunja registers the exact Authentik OIDC callback with explicit provider and grants", () => {
	const oauth = resources.find(
		(resource) =>
			resource.type === "authentik:index/providerOauth2:ProviderOauth2" &&
			resource.name === "vikunja",
	);
	expect(oauth?.provider).toContain("::provider::");
	expect(oauth?.inputs).toMatchObject({
		clientId: "vikunja",
		clientType: "confidential",
		signingKey: "signing-key",
		includeClaimsInIdToken: true,
		grantTypes: ["authorization_code", "refresh_token"],
		allowedRedirectUris: [
			{
				matching_mode: "strict",
				redirect_uri_type: "authorization",
				url: "https://todo.example-tailnet.ts.net/auth/openid/authentik",
			},
		],
		propertyMappings: ["openid", "profile", "email"].map(
			(scope) => `goauthentik.io/providers/oauth2/scope-${scope}`,
		),
	});
	expect(
		resources.find(
			(resource) =>
				resource.type === "authentik:index/application:Application" &&
				resource.name === "vikunja",
		)?.inputs,
	).toMatchObject({ slug: "vikunja", protocolProvider: 42 });
});
