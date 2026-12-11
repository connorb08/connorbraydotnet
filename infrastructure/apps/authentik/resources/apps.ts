import { defineApp } from "./config";
import { all } from "@pulumi/pulumi";

export const netbird = defineApp((config) => ({
	protocol: "oidc",
	slug: "netbird",
	name: "NetBird",
	icon: "netbird",
	url: config.netbirdUrl,
	clientId: "netbird",
	redirectUris: config.netbirdUrl.apply((url) => [
		{ matching_mode: "strict" as const, url: `${url}/oauth2/callback` },
		{ matching_mode: "strict" as const, url: `${url}/oauth2/logout/callback` },
	]),
}));

export const vault = defineApp((config) => ({
	protocol: "oidc",
	slug: "vault",
	name: "Vault",
	icon: "vault",
	url: config.vaultUrl,
	// Vault can't start OIDC from a link; this opens its login form with OIDC already chosen.
	launchUrl: `${config.vaultUrl}/ui/vault/auth?with=oidc%2F`,
	// The Vault stack grants its admin policy to the admin group's `groups` claim.
	admins: true,
	clientId: "vault",
	redirectUris: [
		{
			matching_mode: "strict",
			url: `${config.vaultUrl}/ui/vault/auth/oidc/oidc/callback`,
		},
		// `vault login -method=oidc` listens here for the CLI callback.
		{ matching_mode: "strict", url: "http://localhost:8250/oidc/callback" },
	],
}));

export const vikunja = defineApp((config) => ({
	protocol: "oidc",
	slug: "vikunja",
	name: "Vikunja",
	icon: "vikunja",
	url: config.vikunjaUrl,
	// Vikunja's login page goes straight to the provider with this key.
	launchUrl: config.vikunjaUrl.apply(
		(url) => `${url}/login?redirectToProvider=authentik`,
	),
	// Vikunja's chart owns the client credentials; the cluster stack exports them.
	clientId: config.vikunjaClientId,
	clientSecret: config.vikunjaClientSecret,
	redirectUris: [
		{
			matching_mode: "strict",
			url: config.vikunjaUrl.apply((url) => `${url}/auth/openid/authentik`),
		},
	],
}));

export const portainer = defineApp((config) => ({
	protocol: "oidc",
	slug: "portainer",
	name: "Portainer",
	icon: "portainer",
	url: config.portainerUrl,
	// Portainer's OAuth sign-in carries no state, so the tile can start it at Authentik: the
	// same authorize request as its login button, which returns to Portainer with a code.
	launchUrl: all([
		config.apiEndpoint,
		config.portainerUrl,
		config.portainerClientId,
	]).apply(
		([authentik, url, clientId]) =>
			`${authentik}/application/o/authorize/?${new URLSearchParams({
				response_type: "code",
				client_id: clientId,
				redirect_uri: `${url}/`,
				scope: "openid profile email",
			}).toString()}`,
	),
	// Portainer's cluster app owns the client credentials; the cluster stack exports them.
	clientId: config.portainerClientId,
	clientSecret: config.portainerClientSecret,
	redirectUris: [
		{
			matching_mode: "strict",
			url: config.portainerUrl.apply((url) => `${url}/`),
		},
	],
}));

/**
 * Jellyfin's LDAP authentication plugin. Jellyfin binds as the service account to search,
 * then as the person signing in; its admin filter matches the admin group.
 */
export const jellyfin = defineApp((config) => ({
	protocol: "ldap",
	slug: "jellyfin",
	name: "Jellyfin",
	icon: "jellyfin",
	// Jellyfin signs in with its own login form; the tile just opens it.
	url: config.jellyfinUrl,
	admins: true,
	baseDn: "dc=connorbray,dc=net",
	serviceAccount: "jellyfin-ldap",
	tailnet: { hostname: "ldap", tag: "tag:ldap" },
}));
