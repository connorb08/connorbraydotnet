import type { AppDefinition } from "../resources/config";
import type { AppAccess } from "./access";
import type { Cradle } from "./container";
import type { LdapApp } from "./ldap";
import type { OidcApp } from "./oidc";
import type { Output } from "@pulumi/pulumi";
import { resolveApp } from "../resources/config";
import { apps as definitions } from "../resources/index";
import { createAccess, validateAssignments } from "./access";
import { createLdapApplication, createLdapBindFlow } from "./ldap";
import { createOidcApplication } from "./oidc";
import { asFunction } from "awilix";

export type BuiltApp = AppAccess & { definition: AppDefinition } & (
		| ({ protocol: "oidc" } & OidcApp)
		| ({ protocol: "ldap" } & LdapApp)
	);

export interface Apps {
	all: ReadonlyMap<string, BuiltApp>;
	oidc(slug: string): AppAccess & OidcApp;
	ldap(slug: string): AppAccess & LdapApp;
}

/** Every app in `resources/apps.ts`, with the access `resources/users.ts` assigns. */
export const apps = asFunction((cradle: Cradle): Apps => {
	const resolved = definitions.map((definition) => resolveApp(definition, cradle.config));
	const slugs = resolved.map((app) => app.slug);
	const duplicate = slugs.find((slug, index) => slugs.indexOf(slug) !== index);
	if (duplicate) {
		throw new Error(`Authentik: app slug "${duplicate}" is defined twice.`);
	}
	validateAssignments(resolved);

	let bindFlow: Output<string> | undefined;
	const all = new Map<string, BuiltApp>();
	for (const definition of resolved) {
		if (definition.protocol === "oidc") {
			const built = createOidcApplication(definition, cradle);
			const access = createAccess(definition, built.application, cradle);
			all.set(definition.slug, { protocol: "oidc", definition, ...built, ...access });
		} else {
			bindFlow ??= createLdapBindFlow(cradle);
			const built = createLdapApplication(definition, bindFlow, cradle);
			const access = createAccess(definition, built.application, cradle);
			all.set(definition.slug, { protocol: "ldap", definition, ...built, ...access });
		}
	}

	return {
		all,
		oidc(slug) {
			const app = all.get(slug);
			if (app?.protocol !== "oidc") {
				throw missing("OIDC", slug);
			}
			return app;
		},
		ldap(slug) {
			const app = all.get(slug);
			if (app?.protocol !== "ldap") {
				throw missing("LDAP", slug);
			}
			return app;
		},
	};
}).singleton();

function missing(protocol: string, slug: string): Error {
	return new Error(`Authentik: no ${protocol} app "${slug}".`);
}
