import type { Cradle } from "./container";
import { users as definitions } from "../resources/users";
import { User } from "@pulumi/authentik";
import { ComponentResource } from "@pulumi/pulumi";
import { asFunction } from "awilix";

/**
 * The accounts in `resources/users.ts`, grouped under one component. Taking someone out of
 * that file hands their account to Authentik rather than deleting it: they keep their
 * account and, since the stack no longer owns them, their group memberships.
 */
export const users = asFunction(({ root: parent, provider }: Cradle): User[] => {
	const root = new ComponentResource(
		"connor-bray:infrastructure:cluster:apps:authentik:Users",
		"users",
		{},
		{ provider, parent },
	);
	return definitions.map(
		({ username, previousUsernames, name, email }) =>
			new User(
				username,
				{ username, name, email },
				{
					provider,
					parent: root,
					retainOnDelete: true,
					aliases: previousUsernames?.map((oldName) => ({ name: oldName })),
				},
			),
	);
}).singleton();
