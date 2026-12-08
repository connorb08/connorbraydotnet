import type { KnownApp } from "./index";
import { defineUsers } from "./config";

/**
 * Accounts this stack owns, and the apps each one can open. Apps not listed for someone are
 * closed to them. `admin` also puts them in the app's admin group (Vault policy, Jellyfin
 * administrator).
 *
 * Only Connor and test or service accounts belong here. Everyone else joins by invitation
 * (the `join` flow) and gets apps by being added to `<App> Users` / `<App> Admins` in
 * Authentik; the stack keeps those members.
 */
export const users = defineUsers<KnownApp>([
	{
		username: "connor",
		previousUsernames: ["connor.bray"],
		name: "Connor",
		email: "connor@connorbray.net",
		apps: {
			netbird: "user",
			vault: "admin",
			vikunja: "user",
			portainer: "user",
			jellyfin: "admin",
		},
	},
	{
		// Test account: a user (never an admin) of every app, for checking what non-admins see.
		username: "ronald.mcdonald",
		name: "Ronald McDonald",
		apps: {
			netbird: "user",
			vault: "user",
			vikunja: "user",
			portainer: "user",
			jellyfin: "user",
		},
	},
]);
