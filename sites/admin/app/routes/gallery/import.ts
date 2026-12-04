import type { Route } from "./+types/import";
import { env } from "cloudflare:workers";
import { log } from "~/log.server";

/** Imports the next few photos from content-manager's `gallery/` folder. */
export async function action(_: Route.ActionArgs) {
	try {
		return { result: await env.GALLERY.importLegacy() };
	} catch (error) {
		log.error("Gallery import failed", { error });
		return { error: error instanceof Error ? error.message : "Import failed." };
	}
}
