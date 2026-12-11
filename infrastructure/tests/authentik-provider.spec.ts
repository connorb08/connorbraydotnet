import type { ResourceTransformationArgs } from "@pulumi/pulumi";
import type { MockResourceArgs } from "@pulumi/pulumi/runtime";
import { isSecret, runtime } from "@pulumi/pulumi";
import { beforeAll, expect, test } from "bun:test";

const resources: MockResourceArgs[] = [];
const registrations: ResourceTransformationArgs[] = [];
const find = (type: string, name: string) =>
	resources.find((resource) => resource.type === type && resource.name === name);
/** Stage UUIDs bound to `flow`, in flow order. */
const flowStages = (flow: string) =>
	resources
		.filter(
			(resource) =>
				resource.type === "authentik:index/flowStageBinding:FlowStageBinding" &&
				resource.inputs.target === `${flow}-uuid`,
		)
		.toSorted((a, b) => Number(a.inputs.order) - Number(b.inputs.order))
		.map((resource) => [resource.inputs.order, resource.inputs.stage]);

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
						portainerUrl: "https://portainer.example-tailnet.ts.net",
						portainerOidcClientId: "portainer",
						portainerOidcClientSecret: "test-portainer-secret",
						emailSenderDomain: "mail.example.com",
						emailSmtpToken: "test-smtp-token",
					};
					state.secretOutputNames = [
						"vikunjaOidcClientSecret",
						"portainerOidcClientSecret",
						"emailSmtpToken",
					];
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
					state.userId = { connor: "7", "ronald.mcdonald": "10" }[args.name] ?? "9";
				}
				if (args.type === "random:index/randomBytes:RandomBytes") {
					state.base64 = "test-netbird-secret";
				}
				return {
					id:
						args.type === "authentik:index/providerOauth2:ProviderOauth2"
							? "42"
							: args.type === "authentik:index/providerLdap:ProviderLdap"
								? "43"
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
				if (args.token === "authentik:index/getGroups:getGroups") {
					// Live members: 8 joined by invitation and was added in Authentik; 10 is
					// owned by the stack but not assigned Vault admin, so it comes out.
					const members: Record<string, number[]> = {
						"NetBird Users": [8, 7],
						"Vikunja Users": [7, 8],
						"Jellyfin Users": [8],
						"Vault Admins": [7, 10],
					};
					const users = members[String(args.inputs.name)];
					return {
						...args.inputs,
						id: "groups",
						groups: users ? [{ name: args.inputs.name, users }] : [],
					};
				}
				if (
					args.token === "authentik:index/getStage:getStage" ||
					args.token === "authentik:index/getPolicyExpression:getPolicyExpression"
				) {
					return { ...args.inputs, id: `${args.inputs.name}-id` };
				}
				if (
					args.token ===
					"authentik:index/getServiceConnectionKubernetes:getServiceConnectionKubernetes"
				) {
					return { ...args.inputs, id: "local-kubernetes" };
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
			"app:jellyfinUrl": "https://jellyfin.example-tailnet.ts.net/",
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
			const { apps } = container.cradle;
			expect(await isSecret(apps.oidc("netbird").clientSecret)).toBe(true);
			expect(await isSecret(apps.oidc("vault").clientSecret)).toBe(true);
			expect(await isSecret(apps.oidc("vikunja").clientSecret)).toBe(true);
			expect(await isSecret(apps.oidc("portainer").clientSecret)).toBe(true);
			expect(await isSecret(apps.ldap("jellyfin").bindPassword)).toBe(true);
			const component = registrations.find(
				(args) => args.type === "connor-bray:infrastructure:cluster:apps:authentik:Users",
			);
			expect(component).toBeDefined();
			expect(component?.opts.parent).toBe(container.cradle.root);
			// The Jellyfin LDAP service account belongs to its application, not the people list.
			for (const user of registrations.filter(
				(args) =>
					args.type === "authentik:index/user:User" && args.name !== "jellyfin-ldap",
			)) {
				expect(user.opts.parent).toBe(component?.resource);
				expect(user.opts.provider).toBe(container.cradle.provider);
				// Taking someone out of resources/users.ts must not delete their account.
				expect(user.opts.retainOnDelete).toBe(true);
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
	expect(users).toHaveLength(3);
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
		metaLaunchUrl: "https://vault.example-tailnet.ts.net/ui/vault/auth?with=oidc%2F",
		metaIcon: "https://connorbray.net/cdn/icons/apps/vault.svg",
		protocolProvider: 42,
	});
	const groups = resources.filter(
		(resource) =>
			resource.type === "authentik:index/group:Group" &&
			resource.name.startsWith("vault-"),
	);
	// Group creation waits on user IDs, so registration order isn't fixed.
	expect(groups.map((group) => group.inputs)).toHaveLength(2);
	expect(groups.map((group) => group.inputs)).toEqual(
		expect.arrayContaining([
			{ name: "Vault Users", users: [7, 10] },
			{ name: "Vault Admins", users: [7] },
		]),
	);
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
		(resource) =>
			resource.type === "authentik:index/flow:Flow" && resource.name === "sign-in",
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
		.map((resource) => [resource.inputs.order, resource.inputs.stage])
		// Bindings register as their stages resolve, not in flow order.
		.toSorted(([a], [b]) => Number(a) - Number(b));
	expect(
		resources
			.filter(
				(resource) =>
					resource.type === "authentik:index/flowStageBinding:FlowStageBinding" &&
					resource.name.startsWith("sign-in-"),
			)
			.every((resource) => resource.inputs.target === "sign-in-uuid"),
	).toBe(true);
	expect(
		find(
			"authentik:index/stageIdentification:StageIdentification",
			"sign-in-identification",
		)?.inputs,
	).toMatchObject({
		userFields: ["username", "email"],
		caseInsensitiveMatching: true,
		pretendUserExists: true,
		webauthnStage: "sign-in-passkey",
		recoveryFlow: "reset-password-uuid",
	});
	// Identification needs a validate stage for passkeys, not the setup stage.
	expect(
		find(
			"authentik:index/stageAuthenticatorValidate:StageAuthenticatorValidate",
			"sign-in-passkey",
		)?.inputs,
	).toMatchObject({ deviceClasses: ["webauthn"], webauthnUserVerification: "required" });
	expect(bindings).toEqual([
		[10, "sign-in-identification"],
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

test("the brand resets passwords by email through Cloudflare, checking a second factor first", () => {
	expect(
		resources.find((resource) => resource.type === "authentik:index/brand:Brand")?.inputs
			.flowRecovery,
	).toBe("reset-password-uuid");
	expect(find("authentik:index/flow:Flow", "reset-password")?.inputs).toMatchObject({
		designation: "recovery",
		authentication: "require_unauthenticated",
	});
	expect(flowStages("reset-password")).toEqual([
		[10, "reset-password-identification"],
		[20, "reset-password-email"],
		[30, "default-authentication-mfa-validation-id"],
		[40, "reset-password-prompt"],
		[50, "reset-password-write"],
		[100, "default-authentication-login-id"],
	]);
	expect(
		find(
			"authentik:index/stageIdentification:StageIdentification",
			"reset-password-identification",
		)?.inputs,
	).toMatchObject({ pretendUserExists: true, showMatchedUser: false });
	expect(
		find("authentik:index/stageEmail:StageEmail", "reset-password-email")?.inputs,
	).toMatchObject({
		useGlobalSettings: false,
		host: "smtp.mx.cloudflare.net",
		port: 465,
		useSsl: true,
		useTls: false,
		username: "api_token",
		// Pulumi's mock wraps a secret in a signed object, so the token stayed secret.
		password: expect.objectContaining({ value: "test-smtp-token" }),
		fromAddress: "identity@mail.example.com",
		template: "email/password_reset.html",
		tokenExpiry: "minutes=30",
	});
	expect(
		find("authentik:index/stagePrompt:StagePrompt", "reset-password-prompt")?.inputs,
	).toEqual({
		name: "reset-password-prompt",
		fields: ["new-password", "new-password-repeat"],
		validationPolicies: ["password-strength"],
	});
	expect(
		find("authentik:index/stageUserWrite:StageUserWrite", "reset-password-write")?.inputs,
	).toMatchObject({
		userCreationMode: "never_create",
	});
	expect(
		find("authentik:index/policyPassword:PolicyPassword", "password-strength")?.inputs,
	).toMatchObject({
		passwordField: "password",
		lengthMin: 12,
		checkHaveIBeenPwned: true,
		checkZxcvbn: true,
	});
});

test("new accounts need an invitation, which sets the username, and a second factor", () => {
	expect(find("authentik:index/flow:Flow", "join")?.inputs).toMatchObject({
		slug: "join",
		designation: "enrollment",
		authentication: "require_unauthenticated",
	});
	expect(flowStages("join")).toEqual([
		[0, "join-invitation"],
		[10, "join-details"],
		[20, "join-write"],
		[30, "join-second-factor"],
		[100, "default-authentication-login-id"],
	]);
	expect(
		find("authentik:index/stageInvitation:StageInvitation", "join-invitation")?.inputs,
	).toMatchObject({
		continueFlowWithoutInvitation: false,
	});
	expect(find("authentik:index/stagePrompt:StagePrompt", "join-details")?.inputs).toEqual(
		{
			name: "join-details",
			fields: [
				"join-username",
				"join-name",
				"join-email",
				"new-password",
				"new-password-repeat",
			],
			validationPolicies: ["join-invitation-has-username", "password-strength"],
		},
	);
	expect(
		find("authentik:index/stagePromptField:StagePromptField", "join-username")?.inputs,
	).toMatchObject({
		fieldKey: "username",
		type: "text_read_only",
	});
	expect(
		find("authentik:index/stageUserWrite:StageUserWrite", "join-write")?.inputs,
	).toMatchObject({
		userCreationMode: "always_create",
		userType: "internal",
		createUsersAsInactive: false,
	});
	expect(
		find(
			"authentik:index/stageAuthenticatorValidate:StageAuthenticatorValidate",
			"join-second-factor",
		)?.inputs,
	).toMatchObject({
		notConfiguredAction: "configure",
		configurationStages: ["passkey", "authenticator-app"],
	});
});

test("people can add passkeys, authenticator apps and backup codes from their settings", () => {
	const setups = [
		["add-passkey", "authenticator_webauthn", "passkey"],
		["add-authenticator-app", "authenticator_totp", "authenticator-app"],
		["add-backup-codes", "authenticator_static", "backup-codes"],
	] as const;
	const types = {
		authenticator_webauthn:
			"authentik:index/stageAuthenticatorWebauthn:StageAuthenticatorWebauthn",
		authenticator_totp: "authentik:index/stageAuthenticatorTotp:StageAuthenticatorTotp",
		authenticator_static:
			"authentik:index/stageAuthenticatorStatic:StageAuthenticatorStatic",
	};
	for (const [flow, kind, stage] of setups) {
		expect(find("authentik:index/flow:Flow", flow)?.inputs).toMatchObject({
			designation: "stage_configuration",
			authentication: "require_authenticated",
		});
		expect(flowStages(flow)).toEqual([[0, stage]]);
		expect(find(types[kind], stage)?.inputs.configureFlow).toBe(`${flow}-uuid`);
	}
	expect(find(types.authenticator_webauthn, "passkey")?.inputs).toMatchObject({
		residentKeyRequirement: "required",
		userVerification: "required",
	});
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
		"portainer",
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
	).toMatchObject({
		slug: "vikunja",
		protocolProvider: 42,
		metaLaunchUrl:
			"https://todo.example-tailnet.ts.net/login?redirectToProvider=authentik",
	});
});

test("Portainer registers the exact Authentik OIDC callback and restricts access to Connor", () => {
	const oauth = resources.find(
		(resource) =>
			resource.type === "authentik:index/providerOauth2:ProviderOauth2" &&
			resource.name === "portainer",
	);
	expect(oauth?.provider).toContain("::provider::");
	expect(oauth?.inputs).toMatchObject({
		clientId: "portainer",
		clientType: "confidential",
		signingKey: "signing-key",
		includeClaimsInIdToken: true,
		grantTypes: ["authorization_code", "refresh_token"],
		allowedRedirectUris: [
			{
				matching_mode: "strict",
				redirect_uri_type: "authorization",
				url: "https://portainer.example-tailnet.ts.net/",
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
				resource.name === "portainer",
		)?.inputs,
	).toMatchObject({
		slug: "portainer",
		protocolProvider: 42,
		metaLaunchUrl:
			"https://identity.example.com/application/o/authorize/?response_type=code&client_id=portainer&redirect_uri=https%3A%2F%2Fportainer.example-tailnet.ts.net%2F&scope=openid+profile+email",
		metaIcon: "https://connorbray.net/cdn/icons/apps/portainer.svg",
	});
});

test("Jellyfin signs in over LDAP through a tailnet outpost, limited to the Jellyfin Users group", () => {
	expect(
		find("authentik:index/providerLdap:ProviderLdap", "jellyfin")?.inputs,
	).toMatchObject({
		baseDn: "dc=connorbray,dc=net",
		bindFlow: "ldap-bind-uuid",
		unbindFlow: "default-invalidation-flow-uuid",
		mfaSupport: false,
	});
	const bindStages = resources
		.filter(
			(resource) =>
				resource.type === "authentik:index/flowStageBinding:FlowStageBinding" &&
				resource.name.startsWith("ldap-bind-"),
		)
		.map((resource) => [
			resource.inputs.target,
			resource.inputs.order,
			resource.inputs.stage,
		]);
	expect(bindStages).toEqual([
		["ldap-bind-uuid", 10, "default-authentication-identification-id"],
		["ldap-bind-uuid", 20, "default-authentication-password-id"],
		["ldap-bind-uuid", 100, "default-authentication-login-id"],
	]);
	expect(
		find("authentik:index/application:Application", "jellyfin")?.inputs,
	).toMatchObject({
		slug: "jellyfin",
		protocolProvider: 43,
		metaLaunchUrl: "https://jellyfin.example-tailnet.ts.net",
		metaIcon: "https://connorbray.net/cdn/icons/apps/jellyfin.svg",
	});
	expect(find("authentik:index/group:Group", "jellyfin-users")?.inputs.users).toEqual([
		7, 8, 10,
	]);
	expect(find("authentik:index/group:Group", "jellyfin-admins")?.inputs.users).toEqual([
		7,
	]);
	expect(find("authentik:index/user:User", "jellyfin-ldap")?.inputs).toMatchObject({
		username: "jellyfin-ldap",
		type: "service_account",
		roles: ["jellyfin-ldap-search"],
	});
	expect(
		find("authentik:index/rbacPermissionRole:RbacPermissionRole", "jellyfin-ldap-search")
			?.inputs,
	).toMatchObject({
		role: "jellyfin-ldap-search",
		objectId: "43",
		permission: "authentik_providers_ldap.search_full_directory",
	});
	expect(
		find("authentik:index/policyBinding:PolicyBinding", "jellyfin-users")?.inputs,
	).toEqual({
		target: "jellyfin-uuid",
		group: "jellyfin-users-group",
		order: 0,
	});
	expect(
		find("authentik:index/policyBinding:PolicyBinding", "jellyfin-ldap-bind")?.inputs,
	).toEqual({ target: "jellyfin-uuid", user: 9, order: 1 });
	const outpost = find("authentik:index/outpost:Outpost", "jellyfin-ldap");
	expect(outpost?.inputs).toMatchObject({
		type: "ldap",
		protocolProviders: [43],
		serviceConnection: "local-kubernetes",
	});
	const outpostConfig = JSON.parse(String(outpost?.inputs.config));
	expect(outpostConfig.kubernetes_service_type).toBe("LoadBalancer");
	expect(outpostConfig.kubernetes_json_patches.service).toContainEqual({
		op: "add",
		path: "/spec/loadBalancerClass",
		value: "tailscale",
	});
});

test("app groups hold the accounts resources/users.ts assigns, and keep members added in Authentik", () => {
	const groups = Object.fromEntries(
		resources
			.filter((resource) => resource.type === "authentik:index/group:Group")
			.map((resource) => [resource.inputs.name, resource.inputs.users]),
	);
	expect(groups).toEqual({
		"NetBird Users": [7, 8, 10],
		"Vault Users": [7, 10],
		"Vault Admins": [7],
		"Vikunja Users": [7, 8, 10],
		"Portainer Users": [7, 10],
		"Jellyfin Users": [7, 8, 10],
		"Jellyfin Admins": [7],
	});
	const bindings = resources
		.filter(
			(resource) =>
				resource.type === "authentik:index/policyBinding:PolicyBinding" &&
				resource.name.endsWith("-users"),
		)
		.map((resource) => resource.inputs)
		.toSorted((a, b) => String(a.target).localeCompare(String(b.target)));
	expect(bindings).toEqual(
		["jellyfin", "netbird", "portainer", "vault", "vikunja"].map((slug) => ({
			target: `${slug}-uuid`,
			group: `${slug}-users-group`,
			order: 0,
		})),
	);
});
