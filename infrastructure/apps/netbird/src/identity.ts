import type { Provider } from "@pulumi/netbird";
import type { Output } from "@pulumi/pulumi";
import { AccountSettings, getGroup } from "@pulumi/netbird";
import { log, output } from "@pulumi/pulumi";

/**
 * Takes NetBird group membership from Authentik. Authentik's `profile` scope puts every
 * group a person belongs to in the `groups` claim; NetBird's embedded IdP passes it on, and
 * on each sign-in NetBird adds the person (and, with propagation, their peers) to a group of
 * the same name, creating it if needed, and drops them from synced groups they have left.
 *
 * Settings this resource leaves out keep their current values, and deleting it changes
 * nothing.
 */
export function createIdentitySync(provider: Provider): AccountSettings {
	return new AccountSettings(
		"account",
		{
			jwtGroupsEnabled: true,
			jwtGroupsClaimName: "groups",
			groupsPropagationEnabled: true,
		},
		{ provider },
	);
}

/**
 * The ID of the group NetBird synced from the Authentik group `name`, or `undefined` until
 * someone in that group has signed in to NetBird and so created it.
 *
 * Sync only adds people to groups it created itself, so this stack must never create a
 * group with a synced name: it looks the group up instead.
 */
export function syncedGroupId(
	provider: Provider,
	name: string,
): Output<string | undefined> {
	return output(
		getGroup({ name }, { provider }).then(
			(group) => {
				if (group.issued !== "jwt") {
					void log.warn(
						`NetBird: the "${name}" group was created by the ${group.issued}, not by sign-in sync, so sync will not add anyone to it. Delete it and sign in again.`,
					);
				}
				return group.id;
			},
			() => {
				void log.warn(
					`NetBird: no "${name}" group yet. It appears when someone in Authentik's "${name}" group signs in to NetBird; run \`pulumi up\` again after that to grant it access.`,
				);
				return undefined;
			},
		),
	);
}
