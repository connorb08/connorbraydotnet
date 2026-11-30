import type { Cradle } from "./container";
import type { Application } from "@pulumi/authentik";
import type { Output } from "@pulumi/pulumi";
import { createOidcApplication } from "./oidc";
import { Group, PolicyBinding } from "@pulumi/authentik";
import { all, output } from "@pulumi/pulumi";
import { asFunction } from "awilix";
import { generateSecret } from "inf-shared/utils";

/** Authentik users allowed to sign in to Vault. Nobody else can open the application. */
const userUsernames = new Set(["connor.bray"]);
/** Vault users whose `groups` claim also grants the Vault admin policy. */
const adminUsernames = new Set(["connor.bray"]);

export interface VaultOidc {
	application: Application;
	userGroup: Group;
	adminGroup: Group;
	clientId: string;
	clientSecret: Output<string>;
	issuer: Output<string>;
}

export const vault = asFunction(
	({ config, provider, root, users, providerFlows }: Cradle): VaultOidc => {
		const clientId = "vault";
		const [, , clientSecret] = generateSecret("vault-oidc", root);
		const application = createOidcApplication(
			"vault",
			{
				name: "Vault",
				clientId,
				clientSecret,
				url: config.vaultUrl,
				icon: "vault",
				redirectUris: output(config.vaultUrl).apply((url) => [
					{ matching_mode: "strict", url: `${url}/ui/vault/auth/oidc/oidc/callback` },
					// `vault login -method=oidc` listens here for the CLI callback.
					{ matching_mode: "strict", url: "http://localhost:8250/oidc/callback" },
				]),
			},
			provider,
			root,
			providerFlows,
		);
		const userGroup = createGroup("vault-users", "Vault Users", userUsernames, {
			users,
			provider,
			root,
		});
		const adminGroup = createGroup("vault-admins", "Vault Admins", adminUsernames, {
			users,
			provider,
			root,
		});
		// An application with any binding is limited to the users those bindings match.
		new PolicyBinding(
			"vault-users",
			{ target: application.uuid, group: userGroup.groupId, order: 0 },
			{ provider, parent: root },
		);
		return {
			application,
			userGroup,
			adminGroup,
			clientId,
			clientSecret,
			issuer: output(config.apiEndpoint).apply((url) => `${url}/application/o/vault/`),
		};
	},
).singleton();

function createGroup(
	resourceName: string,
	name: string,
	usernames: ReadonlySet<string>,
	{ users, provider, root: parent }: Pick<Cradle, "users" | "provider" | "root">,
): Group {
	return new Group(
		resourceName,
		{
			name,
			users: all(users.map((user) => all([user.username, user.userId]))).apply(
				(entries) =>
					entries
						.filter(([username]) => usernames.has(username))
						.map(([, id]) => {
							const value = Number(id);
							if (!Number.isSafeInteger(value) || value <= 0) {
								throw new Error("Vault: Authentik user ID must be a positive integer.");
							}
							return value;
						}),
			),
		},
		{ provider, parent },
	);
}
