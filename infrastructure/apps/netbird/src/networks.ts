import type { Provider } from "@pulumi/netbird";
import type { Output } from "@pulumi/pulumi";
import { syncedGroupId } from "./identity";
import { Group, Network, NetworkResource, Policy } from "@pulumi/netbird";
import { all } from "@pulumi/pulumi";

/** The Authentik group (and NetBird synced group) whose members can use Jellyfin. */
export const jellyfinUsersGroup = "Jellyfin Users";

/**
 * Zero-trust groups, networks, and access policies for wiring internal services.
 *
 * Groups intentionally omit `peers` so peers assigned via setup keys, the UI,
 * or IdP sync are not overwritten on `pulumi up`.
 *
 * To expose Jellyfin to specific users over NetBird:
 * 1. Put the Jellyfin peer in `Media Servers` (or set `jellyfinResource.address`
 *    to its LAN IP/CIDR, enable it, and attach a `NetworkRouter` using the
 *    `Homelab Routers` group).
 * 2. Add people to `Jellyfin Users` in Authentik (or, for accounts the stack owns, give
 *    them `jellyfin` in `apps/authentik/resources/users.ts`). NetBird syncs that group on
 *    their next sign-in.
 * 3. `Jellyfin Access` allows `Admins` and `Jellyfin Users` to reach TCP 8096/8920
 *    on `Media Servers` — and nothing else on your network.
 */
export function createNetworksAndAccess(
	provider: Provider,
	internalDomain: Output<string>,
) {
	const opts = { provider };

	// Client / user groups (who is connecting)
	const admins = new Group("admins", { name: "Admins" }, opts);
	const jellyfinUsers = syncedGroupId(provider, jellyfinUsersGroup);
	const homelabUsers = new Group("homelab-users", { name: "Homelab Users" }, opts);

	// Server / infrastructure groups (what they connect to)
	const homelabRouters = new Group("homelab-routers", { name: "Homelab Routers" }, opts);
	const mediaServers = new Group("media-servers", { name: "Media Servers" }, opts);
	const homelabServers = new Group("homelab-servers", { name: "Homelab Servers" }, opts);

	// Logical networks for grouping LAN/self-hosted resources behind routing peers
	const mediaNetwork = new Network(
		"media",
		{
			name: "Media",
			description: "Media services such as Jellyfin",
		},
		opts,
	);
	const homelabNetwork = new Network(
		"homelab",
		{
			name: "Homelab",
			description: "Internal homelab LAN services",
		},
		opts,
	);

	// Example LAN resource for Jellyfin; disabled until its real LAN IP/CIDR and
	// a NetworkRouter peer are attached (not needed if Jellyfin runs NetBird directly).
	const jellyfinResource = new NetworkResource(
		"jellyfin",
		{
			networkId: mediaNetwork.id,
			name: "Jellyfin",
			description:
				"Example Jellyfin resource — set address to LAN IP/CIDR and enable once a routing peer is attached",
			address: internalDomain.apply((domain) => `jellyfin.${domain}`),
			groups: [mediaServers.id],
			enabled: false,
		},
		opts,
	);

	// Access policies
	const adminsAccess = new Policy(
		"admins-access",
		{
			name: "Admins Access",
			description: "Allow Admins full bidirectional access to managed server groups",
			enabled: true,
			rules: [
				{
					name: "admins-all-servers",
					description: "Allow all protocols from Admins to server and router groups",
					enabled: true,
					action: "accept",
					bidirectional: true,
					protocol: "all",
					sources: [admins.id],
					destinations: [homelabServers.id, mediaServers.id, homelabRouters.id],
				},
			],
		},
		opts,
	);

	const jellyfinAccess = new Policy(
		"jellyfin-access",
		{
			name: "Jellyfin Access",
			description:
				"Allow Admins and Jellyfin Users to reach Jellyfin on ports 8096 and 8920",
			enabled: true,
			rules: [
				{
					name: "jellyfin-http-https",
					description: "Allow TCP 8096 (HTTP) and 8920 (HTTPS) to Media Servers",
					enabled: true,
					action: "accept",
					bidirectional: false,
					protocol: "tcp",
					ports: ["8096", "8920"],
					// Admins only until sign-in sync has created `Jellyfin Users`.
					sources: all([admins.id, jellyfinUsers]).apply(([admin, jellyfin]) =>
						jellyfin ? [admin, jellyfin] : [admin],
					),
					destinations: [mediaServers.id],
				},
			],
		},
		opts,
	);

	const homelabWebAccess = new Policy(
		"homelab-web-access",
		{
			name: "Homelab Web Access",
			description: "Allow Admins and Homelab Users to reach HTTP/HTTPS homelab services",
			enabled: true,
			rules: [
				{
					name: "homelab-http-https",
					description: "Allow TCP 80 and 443 to Homelab Servers",
					enabled: true,
					action: "accept",
					bidirectional: false,
					protocol: "tcp",
					ports: ["80", "443"],
					sources: [admins.id, homelabUsers.id],
					destinations: [homelabServers.id],
				},
			],
		},
		opts,
	);

	return {
		groups: {
			admins,
			homelabUsers,
			homelabRouters,
			mediaServers,
			homelabServers,
		},
		syncedGroups: { jellyfinUsers },
		networks: {
			media: mediaNetwork,
			homelab: homelabNetwork,
		},
		resources: {
			jellyfin: jellyfinResource,
		},
		policies: {
			adminsAccess,
			jellyfinAccess,
			homelabWebAccess,
		},
	};
}
