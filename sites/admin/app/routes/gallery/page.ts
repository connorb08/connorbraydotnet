import type { Route } from "./+types/page";
import { filterFrom } from "./filter";
import { env } from "cloudflare:workers";
import { log } from "~/log.server";

/** The next page of every photo (unpublished included) as JSON, for infinite scroll. */
export async function loader({ request }: Route.LoaderArgs) {
	const url = new URL(request.url);
	try {
		return Response.json(
			await env.GALLERY.listPhotos({
				...filterFrom(url),
				cursor: url.searchParams.get("cursor") ?? undefined,
			}),
		);
	} catch (error) {
		log.error("Couldn't load a gallery page", { error });
		return Response.json({ error: "Couldn't load photos." }, { status: 502 });
	}
}
