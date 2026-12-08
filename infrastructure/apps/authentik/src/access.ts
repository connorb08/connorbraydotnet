import type { AppDefinition, Role } from "../resources/config";
import type { Cradle } from "./container";
import type { Application } from "@pulumi/authentik";
import { users as definitions } from "../resources/users";
import { positiveInteger } from "./ids";
import { getGroupsOutput, Group, PolicyBinding } from "@pulumi/authentik";
import { all } from "@pulumi/pulumi";

export interface AppAccess {
	userGroup: Group;
	adminGroup?: Group;
}

/** Usernames assigned to `slug` with at least `role`. */
function assigned(slug: string, role: Role): Set<string> {
	return new Set(
		definitions
			.filter((user) => {
				const userRole = roleIn(user, slug);
				return userRole === role || userRole === "admin";
			})
			.map((user) => user.username),
	);
}

/** A user's role in an app, looked up by the slug of an already-resolved definition. */
function roleIn(user: (typeof definitions)[number], slug: string): Role | undefined {
	const assignments: Partial<Record<string, Role>> = user.apps;
	return assignments[slug];
}

/**
 * Fails on an assignment to an unknown app, or `admin` on an app without an admin group.
 * `resources/users.ts` is type-checked against the definitions; this guards the runtime too.
 */
export function validateAssignments(apps: readonly AppDefinition[]): void {
	const bySlug = new Map(apps.map((app) => [app.slug, app]));
	for (const user of definitions) {
		for (const [slug, role] of Object.entries(user.apps)) {
			const app = bySlug.get(slug);
			if (!app) {
				throw new Error(`Authentik: ${user.username} is assigned unknown app "${slug}".`);
			}
			if (role === "admin" && !app.admins) {
				throw new Error(
					`Authentik: ${user.username} is an admin of ${app.name}, which has no admin group.`,
				);
			}
		}
	}
}

/**
 * `<name> Users` (and `<name> Admins` when the app has admins). The accounts in
 * `resources/users.ts` are members exactly as assigned there; anyone else, such as people
 * who joined by invitation, stays a member for as long as they're added in Authentik. A
 * binding limits the application to its users group: with any binding, Authentik only lets
 * in the users the bindings match.
 */
export function createAccess(
	app: AppDefinition,
	application: Application,
	{ users, provider, root }: Pick<Cradle, "users" | "provider" | "root">,
): AppAccess {
	const group = (suffix: "users" | "admins", label: string, role: Role) =>
		createGroup(
			`${app.slug}-${suffix}`,
			`${app.name} ${label}`,
			assigned(app.slug, role),
			{
				users,
				provider,
				root,
			},
		);
	const userGroup = group("users", "Users", "user");
	const adminGroup = app.admins ? group("admins", "Admins", "admin") : undefined;
	new PolicyBinding(
		`${app.slug}-users`,
		{ target: application.uuid, group: userGroup.groupId, order: 0 },
		{ provider, parent: root },
	);
	return { userGroup, adminGroup };
}

function createGroup(
	resourceName: string,
	name: string,
	usernames: ReadonlySet<string>,
	{ users, provider, root: parent }: Pick<Cradle, "users" | "provider" | "root">,
): Group {
	// The provider replaces the whole member list on every update, so the list it's given
	// keeps the group's current members that this stack doesn't own. A group not created yet
	// has none.
	const current = getGroupsOutput({ name }, { provider, parent }).groups.apply((groups) =>
		groups.filter((group) => group.name === name).flatMap((group) => group.users ?? []),
	);
	return new Group(
		resourceName,
		{
			name,
			users: all([
				current,
				all(users.map((user) => all([user.username, user.userId]))),
			]).apply(([members, entries]) => {
				const toId = positiveInteger(`${name}: Authentik user ID`);
				const owned = new Set(entries.map(([, id]) => toId(id)));
				const assignedUsers = entries
					.filter(([username]) => usernames.has(username))
					.map(([, id]) => toId(id));
				const others = members.filter((id) => !owned.has(id));
				return [...new Set([...assignedUsers, ...others])].toSorted((a, b) => a - b);
			}),
		},
		{ provider, parent },
	);
}
