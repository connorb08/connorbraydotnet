import type { OidcAppDefinition } from "../resources/config";
import type { Cradle } from "./container";
import type { Output } from "@pulumi/pulumi";
import { positiveInteger } from "./ids";
import {
	Application,
	getCertificateKeyPairOutput,
	getPropertyMappingProviderScopeOutput,
	ProviderOauth2,
} from "@pulumi/authentik";
import { output, secret } from "@pulumi/pulumi";
import { generateSecret } from "inf-shared/utils";

/**
 * An application library icon. The SVGs live in the content manager's seed
 * (`services/content-manager/seed/icons/apps/`) and are served through the site's `/cdn/` route.
 */
export function appIcon(name: string): string {
	return `https://connorbray.net/cdn/icons/apps/${name}.svg`;
}

export interface OidcApp {
	application: Application;
	clientId: Output<string>;
	clientSecret: Output<string>;
	issuer: Output<string>;
}

export function createOidcApplication(
	app: OidcAppDefinition,
	{
		config,
		provider,
		root,
		providerFlows,
	}: Pick<Cradle, "config" | "provider" | "root" | "providerFlows">,
): OidcApp {
	const options = { provider, parent: root };
	const clientSecret =
		app.clientSecret === undefined
			? generateSecret(`${app.slug}-oidc`, root)[2]
			: secret(output(app.clientSecret));
	const signingKey = getCertificateKeyPairOutput(
		{ name: "authentik Self-signed Certificate" },
		options,
	);
	const scopes = ["openid", "profile", "email"].map(
		(scope) =>
			getPropertyMappingProviderScopeOutput(
				{ managed: `goauthentik.io/providers/oauth2/scope-${scope}` },
				options,
			).id,
	);
	const oauth = new ProviderOauth2(
		app.slug,
		{
			name: app.name,
			clientId: app.clientId,
			clientSecret,
			clientType: "confidential",
			grantTypes: ["authorization_code", "refresh_token"],
			authorizationFlow: providerFlows.authorization,
			invalidationFlow: providerFlows.invalidation,
			signingKey: signingKey.id,
			includeClaimsInIdToken: true,
			propertyMappings: scopes,
			allowedRedirectUris: output(app.redirectUris).apply((uris) =>
				uris.map((uri) => ({ redirect_uri_type: "authorization", ...uri })),
			),
		},
		options,
	);
	const application = new Application(
		app.slug,
		{
			name: app.name,
			slug: app.slug,
			metaLaunchUrl: app.launchUrl ?? app.url,
			metaIcon: appIcon(app.icon),
			protocolProvider: oauth.id.apply(
				positiveInteger(`${app.name}: Authentik OAuth2 provider ID`),
			),
		},
		options,
	);
	return {
		application,
		clientId: output(app.clientId),
		clientSecret,
		issuer: output(config.apiEndpoint).apply(
			(url) => `${url}/application/o/${app.slug}/`,
		),
	};
}
