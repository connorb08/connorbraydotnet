import type { Cradle } from "./container";
import { users as definitions } from "../resources/users";
import { User } from "@pulumi/authentik";
import { ComponentResource } from "@pulumi/pulumi";
import { asFunction } from "awilix";

/** The people in `resources/users.ts`, grouped under one component. */
export const users = asFunction(({ root: parent, provider }: Cradle) => {
	const root = new ComponentResource(
		"connor-bray:infrastructure:cluster:apps:authentik:Users",
		"users",
		{},
		{ provider, parent },
	);
	return definitions.map(
		({ username, name, email }) =>
			new User(username, { username, name, email }, { provider, parent: root }),
	);
}).singleton();
