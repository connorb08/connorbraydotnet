// netbirdio/netbird terraform provider

// Authelia auth?

// ory hydra and ory kratos?

// authentik?

// authentik - Using the Gateway API

// Yes, you can map multiple domains to the same public IP address and route them to different Kubernetes services.

// vikunja

// donetick

import type * as Authentik from "inf-apps-auth";
import type * as Cluster from "inf-cluster";
import { IdentityProvider, Provider } from "@pulumi/netbird";
import { Config } from "@pulumi/pulumi";
import { requireCredential } from "inf-shared/config";
import { StackRef } from "inf-shared/stack-ref";

const cluster = StackRef<typeof Cluster>("cluster");
const authentik = StackRef<typeof Authentik>("authentik");
const managementUrl = cluster.requireOutput("netbirdUrl");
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

export const authentikIdentityProviderId = identityProvider.id;
export const authentikRedirectUrl = managementUrl.apply(
	(url) => `${url}/oauth2/callback`,
);
