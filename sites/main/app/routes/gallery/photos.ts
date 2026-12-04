import type { Route } from "./+types/photos";
import { cfContext } from "#app/context";
import { log } from "#app/log.server";
import { filterFrom } from "./filter";

/** The gallery's next page as JSON: `?cursor=…` plus the page's `album`/`label` filter. */
export async function loader({ request, context }: Route.LoaderArgs) {
	const url = new URL(request.url);
	const cursor = url.searchParams.get("cursor") ?? undefined;
	const { env } = context.get(cfContext);
	try {
		const page = await env.GALLERY.listPhotos({ ...filterFrom(url), cursor });
		return Response.json(page, {
			headers: { "Cache-Control": "public, max-age=60" },
		});
	} catch (error) {
		log.error("Couldn't load a gallery page", { error });
		return Response.json({ error: "Couldn't load photos." }, { status: 502 });
	}
}
