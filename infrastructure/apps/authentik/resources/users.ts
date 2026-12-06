import type { KnownApp } from "./index";
import { defineUsers } from "./config";

/**
 * People, and the apps each one can open. Apps not listed for someone are closed to them.
 * `admin` also puts them in the app's admin group (Vault policy, Jellyfin administrator).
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
		username: "ryan",
		name: "Ryan",
		apps: {
			netbird: "user",
			vikunja: "user",
			jellyfin: "user",
		},
	},
]);
