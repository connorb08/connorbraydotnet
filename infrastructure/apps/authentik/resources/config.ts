import type { StackConfig } from "../src/config";
import type { Input } from "@pulumi/pulumi";

/** What a person can do in an app. `admin` includes `user`. */
export type Role = "user" | "admin";

/** An account this stack creates and owns. */
export interface UserDefinition<App extends AppDefinition = AppDefinition> {
	username: string;
	/** Previous Pulumi resource names for this user so renames update in place. */
	previousUsernames?: readonly string[];
	name: string;
	email?: string;
	/** The apps this person can open, by app slug. */
	apps: AppAssignments<App>;
}

/**
 * Optional roles keyed by each app's slug. `admin` is only allowed on apps defined with
 * `admins: true`, since only those have an admin group.
 */
export type AppAssignments<App extends AppDefinition> = {
	[A in App as A["slug"]]?: A extends { admins: true } ? Role : "user";
};

interface AppDefinitionBase {
	/** Authentik application slug; also the prefix of every resource the app creates. */
	slug: string;
	name: string;
	/** Icon file name (without `.svg`) under the content manager's `icons/apps/`. */
	icon: string;
	/** The app's address. */
	url: Input<string>;
	/**
	 * Where the application library tile sends people, when that isn't `url`: an address
	 * that starts the app's Authentik sign-in, so someone already signed in to Authentik
	 * goes straight in instead of stopping at the app's own login page.
	 */
	launchUrl?: Input<string>;
	/**
	 * Whether the app has a `<name> Admins` group for `admin` users. Every app has a
	 * `<name> Users` group, and only its members (admins included) can open the app.
	 */
	admins?: boolean;
}

export interface RedirectUri {
	matching_mode: "strict" | "regex";
	url: Input<string>;
}

/** An app that signs people in with OpenID Connect. */
export interface OidcAppDefinition extends AppDefinitionBase {
	protocol: "oidc";
	clientId: Input<string>;
	/** Leave out to have the stack generate one. */
	clientSecret?: Input<string>;
	redirectUris: Input<Input<RedirectUri>[]>;
}

/** An app that checks passwords over LDAP, through an outpost on the tailnet. */
export interface LdapAppDefinition extends AppDefinitionBase {
	protocol: "ldap";
	baseDn: string;
	/** The service account the app binds as to search the directory. */
	serviceAccount: string;
	/** How the outpost's service appears on the tailnet. */
	tailnet: { hostname: string; tag: string };
}

export type AppDefinition = OidcAppDefinition | LdapAppDefinition;

/** A definition, or a function that builds it from the stack config. */
export type Definition<T> = T | ((config: StackConfig) => T);

/** The app definition a `Definition` produces. */
export type Resolved<D> = D extends (config: StackConfig) => infer T ? T : D;

/** `const` keeps literal slugs and `admins: true`, which `UserDefinition` checks against. */
export const defineApp = <const T extends AppDefinition>(definition: Definition<T>) =>
	definition;
export const defineUsers = <App extends AppDefinition>(users: UserDefinition<App>[]) =>
	users;

/** An app definition as an object, calling it with the stack config if it's a function. */
export function resolveApp(
	definition: Definition<AppDefinition>,
	config: StackConfig,
): AppDefinition {
	return typeof definition === "function" ? definition(config) : definition;
}
