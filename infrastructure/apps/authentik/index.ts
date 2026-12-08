import { container } from "./src/container";
import { interpolate } from "@pulumi/pulumi";

const { apps, brand, config, enrollment, users: people } = container.cradle;

export const users = people.map((user) => ({
	id: user.userId,
	username: user.username,
}));

export const brandDomain = brand.domain;

/** Where an invitation link lands, with `?itoken=<invitation>` appended. */
export const joinUrl = interpolate`${config.apiEndpoint}/if/flow/${enrollment.flow.slug}/`;

const netbird = apps.oidc("netbird");
export const netbirdApplication = netbird.application.slug;
export const netbirdOidcClientId = netbird.clientId;
export const netbirdOidcClientSecret = netbird.clientSecret;
export const netbirdOidcIssuer = netbird.issuer;

const vault = apps.oidc("vault");
export const vaultApplication = vault.application.slug;
export const vaultOidcClientId = vault.clientId;
export const vaultOidcClientSecret = vault.clientSecret;
export const vaultOidcIssuer = vault.issuer;
export const vaultUserGroup = vault.userGroup.name;
if (!vault.adminGroup) {
	throw new Error("Authentik: Vault needs an admin group for its admin policy.");
}
export const vaultAdminGroup = vault.adminGroup.name;

export const vikunjaApplication = apps.oidc("vikunja").application.slug;
export const portainerApplication = apps.oidc("portainer").application.slug;

const jellyfin = apps.ldap("jellyfin");
export const jellyfinLdapBaseDn = jellyfin.baseDn;
export const jellyfinLdapBindDn = jellyfin.bindDn;
export const jellyfinLdapBindPassword = jellyfin.bindPassword;
export const jellyfinLdapUserFilter = jellyfin.memberOf("Jellyfin Users");
export const jellyfinLdapAdminFilter = jellyfin.memberOf("Jellyfin Admins");
export const jellyfinLdapTailnetHostname = jellyfin.tailnetHostname;
