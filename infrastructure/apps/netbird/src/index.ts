import type * as Authentik from "inf-apps-auth";
import type * as Cluster from "inf-cluster";
import { createInternalDns } from "./dns";
import { createIdentitySync } from "./identity";
import { createNetworksAndAccess } from "./networks";
import { createCustomDomains } from "./proxy";
import { IdentityProvider, Provider } from "@pulumi/netbird";
import { Config } from "@pulumi/pulumi";
import { requireCredential } from "inf-shared/config";
import { StackRef } from "inf-shared/stack-ref";

const cluster = StackRef<typeof Cluster>("cluster");
const authentik = StackRef<typeof Authentik>("authentik");
const managementUrl = cluster.requireOutput("netbirdUrl");
const brayDomainName = cluster.requireOutput("brayDomainName");
const netbirdProxyDomain = cluster.requireOutput("netbirdProxyDomain");
const internalDomain = brayDomainName.apply((domain) => `int.${domain}`);

const provider = new Provider("netbird", {
	managementUrl,
	token: requireCredential(new Config("app"), "netbirdApiToken", "NetBird"),
});

const identityProvider = new IdentityProvider(
	"authentik",
	{
		name: "Authentik",
		type: "oidc",
		clientId: authentik.requireOutput("netbirdOidcClientId"),
		clientSecret: authentik.requireOutput("netbirdOidcClientSecret"),
		issuer: authentik.requireOutput("netbirdOidcIssuer"),
	},
	{ provider },
);

const identitySync = createIdentitySync(provider);
const { internalZone } = createInternalDns(provider, internalDomain);
const { brayCustomDomain } = createCustomDomains(
	provider,
	brayDomainName,
	netbirdProxyDomain,
);
const { groups, syncedGroups, networks, resources, policies } = createNetworksAndAccess(
	provider,
	internalDomain,
);

export const authentikIdentityProviderId = identityProvider.id;
export const authentikRedirectUrl = managementUrl.apply(
	(url) => `${url}/oauth2/callback`,
);
export const internalDnsZoneId = internalZone.id;
export const internalDnsDomain = internalDomain;
export const customProxyDomainId = brayCustomDomain.id;
export const customProxyDomain = brayCustomDomain.domain;
export const customProxyDomainValidated = brayCustomDomain.validated;
export const groupIds = {
	admins: groups.admins.id,
	homelabUsers: groups.homelabUsers.id,
	homelabRouters: groups.homelabRouters.id,
	mediaServers: groups.mediaServers.id,
	homelabServers: groups.homelabServers.id,
};
/** Groups NetBird syncs from Authentik on sign-in; unset until the first member signs in. */
export const syncedGroupIds = {
	jellyfinUsers: syncedGroups.jellyfinUsers,
};
export const jwtGroupsClaimName = identitySync.jwtGroupsClaimName;
export const networkIds = {
	media: networks.media.id,
	homelab: networks.homelab.id,
};
export const jellyfinResourceId = resources.jellyfin.id;
export const policyIds = {
	adminsAccess: policies.adminsAccess.id,
	jellyfinAccess: policies.jellyfinAccess.id,
	homelabWebAccess: policies.homelabWebAccess.id,
};
