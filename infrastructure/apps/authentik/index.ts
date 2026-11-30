import { container } from "./src/container";

export const users = container.cradle.users.map((user) => ({
	id: user.userId,
	username: user.username,
}));

export const brandDomain = container.cradle.brand.domain;
export const netbirdApplication = container.cradle.netbird.application.slug;
export const netbirdOidcClientId = container.cradle.netbird.clientId;
export const netbirdOidcClientSecret = container.cradle.netbird.clientSecret;
export const netbirdOidcIssuer = container.cradle.netbird.issuer;
export const vaultApplication = container.cradle.vault.application.slug;
export const vaultOidcClientId = container.cradle.vault.clientId;
export const vaultOidcClientSecret = container.cradle.vault.clientSecret;
export const vaultOidcIssuer = container.cradle.vault.issuer;
export const vaultUserGroup = container.cradle.vault.userGroup.name;
export const vaultAdminGroup = container.cradle.vault.adminGroup.name;
export const vikunjaApplication = container.cradle.vikunja.slug;
