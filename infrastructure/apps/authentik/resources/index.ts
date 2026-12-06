import type { Resolved } from "./config";
import { jellyfin, netbird, portainer, vault, vikunja } from "./apps";

export * from "./config";
export { users } from "./users";

/** Every application the stack creates. */
export const apps = [netbird, vault, vikunja, portainer, jellyfin];

/** The defined apps, with their literal slugs; `users.ts` assigns roles against these. */
export type KnownApp = Resolved<(typeof apps)[number]>;
