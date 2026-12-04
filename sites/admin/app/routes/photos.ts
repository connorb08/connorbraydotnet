import type { Route } from "./+types/photos";
import { env } from "cloudflare:workers";

/** Admin thumbnails: `/photos/<key>?size=sm|md|lg|xl`, resized by the gallery worker. */
export function loader({ params, request }: Route.LoaderArgs) {
	// The route is `/photos/*`, so the splat is the key without its `photos/` prefix.
	const name = params["*"];
	if (!name || name.includes("..")) {
		return new Response("Not Found", { status: 404 });
	}
	const key = `photos/${name}`;
	const size = new URL(request.url).searchParams.get("size") ?? "md";
	return env.GALLERY.fetch(
		new Request(`https://gallery/img/${key}?size=${encodeURIComponent(size)}`, {
			headers: { Accept: request.headers.get("Accept") ?? "image/*" },
		}),
	);
}
