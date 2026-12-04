import type { Route } from "./+types/photos";
import { cfContext } from "#app/context";
import { forbiddenReferer } from "#app/referer";

/**
 * A gallery photo's original file, from the gallery worker. In production Cloudflare resizes
 * from here (`/cdn-cgi/image/…/photos/<key>`), keeping its Content Credentials.
 */
export async function loader({ request, params, context }: Route.LoaderArgs) {
	if (forbiddenReferer(request)) {
		return new Response("Forbidden", { status: 403 });
	}
	// The route is `/photos/*`, so the splat is the key without its `photos/` prefix.
	const name = params["*"];
	if (!name || name.includes("..")) {
		return new Response("Not Found", { status: 404 });
	}
	const key = `photos/${name}`;
	const { env } = context.get(cfContext);
	const headers = new Headers();
	const etag = request.headers.get("If-None-Match");
	if (etag) {
		headers.set("If-None-Match", etag);
	}
	return env.GALLERY.fetch(new Request(`https://gallery/original/${key}`, { headers }));
}
