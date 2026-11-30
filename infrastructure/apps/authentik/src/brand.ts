import type { Cradle } from "./container";
import { Brand, getFlowOutput } from "@pulumi/authentik";
import { output } from "@pulumi/pulumi";
import { asFunction } from "awilix";
import { readFileSync } from "node:fs";

const site = "https://connorbray.net";

/** The brand served on the Authentik hostname; it takes precedence over the default brand. */
export const brand = asFunction(({ config, provider, root, signIn }: Cradle) => {
	const options = { provider, parent: root };
	const flow = (slug: string) => getFlowOutput({ slug }, options).id;
	return new Brand(
		"connorbray",
		{
			domain: output(config.apiEndpoint).apply((url) => new URL(url).hostname),
			default: false,
			brandingTitle: "Connor Bray",
			brandingLogo: `${site}/logo.png`,
			brandingFavicon: `${site}/favicon.ico`,
			brandingCustomCss: readFileSync(
				new URL("../files/brand.css", import.meta.url),
				"utf8",
			),
			flowAuthentication: signIn.uuid,
			flowInvalidation: flow("default-invalidation-flow"),
			flowUserSettings: flow("default-user-settings-flow"),
			attributes: JSON.stringify({ settings: { theme: { base: "dark" } } }),
		},
		options,
	);
}).singleton();
