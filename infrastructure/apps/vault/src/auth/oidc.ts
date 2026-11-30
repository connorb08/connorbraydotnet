import type { ComponentResourceOptions } from "@pulumi/pulumi";
import type * as Authentik from "inf-apps-auth";
import { ComponentResource, Config, secret } from "@pulumi/pulumi";
import { identity, jwt, type Policy } from "@pulumi/vault";
import { StackRef } from "inf-shared/stack-ref";

const roleName = "default";
const cliCallback = "http://localhost:8250/oidc/callback";

/**
 * Authentik single sign-on. Only members of the Authentik Vault user group can
 * sign in, with the `default` policy; members of the admin group also get the
 * admin policy.
 */
export const oidcAuth = (adminPolicy: Policy, options?: ComponentResourceOptions) => {
	const root = new ComponentResource(
		"connor-bray:infrastructure/vault/auth:Oidc",
		"oidc-auth",
		{},
		options,
	);
	const authentik = StackRef<typeof Authentik>("authentik", undefined, { parent: root });
	const address = new Config("vault").require("address").replace(/\/+$/, "");
	const backend = new jwt.AuthBackend(
		"authentik-oidc",
		{
			type: "oidc",
			path: "oidc",
			description: "Authentik",
			oidcDiscoveryUrl: authentik.requireOutput("vaultOidcIssuer"),
			oidcClientId: authentik.requireOutput("vaultOidcClientId"),
			oidcClientSecret: secret(authentik.requireOutput("vaultOidcClientSecret")),
			defaultRole: roleName,
			tune: { listingVisibility: "unauth", tokenType: "default-service" },
		},
		{ parent: root },
	);
	const role = new jwt.AuthBackendRole(
		"authentik-oidc-default",
		{
			backend: backend.path,
			roleName,
			roleType: "oidc",
			userClaim: "preferred_username",
			groupsClaim: "groups",
			// Authentik already blocks other users; reject them here too.
			boundClaims: { groups: authentik.requireOutput("vaultUserGroup") },
			oidcScopes: ["openid", "profile", "email"],
			allowedRedirectUris: [`${address}/ui/vault/auth/oidc/oidc/callback`, cliCallback],
			claimMappings: { email: "email", name: "name" },
			tokenPolicies: ["default"],
			tokenTtl: 3600,
			tokenMaxTtl: 28_800,
		},
		{ parent: root },
	);
	const adminGroup = new identity.Group(
		"authentik-vault-admins",
		{ name: "authentik-vault-admins", type: "external", policies: [adminPolicy.name] },
		{ parent: root },
	);
	const adminAlias = new identity.GroupAlias(
		"authentik-vault-admins",
		{
			name: authentik.requireOutput("vaultAdminGroup"),
			mountAccessor: backend.accessor,
			canonicalId: adminGroup.id,
		},
		{ parent: root },
	);
	return { root, backend, role, adminGroup, adminAlias };
};
