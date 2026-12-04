import img from "./img";
import { Hono } from "hono";

/**
 * HTTP side of the worker, reached only through service bindings (it has no routes):
 * `/original/<key>` serves stored bytes untouched (so Cloudflare's resizer keeps Content
 * Credentials), `/img/<key>?size=` serves an Images-binding resize.
 */
export const http = new Hono<{ Bindings: CloudflareBindings }>();

http.get("/original/:key{.+}", async (ctx) => {
	const { key } = ctx.req.param();
	const object = await ctx.env.BUCKET.get(key, {
		onlyIf: ctx.req.raw.headers,
	});
	if (!object) {
		return ctx.json({ error: "Not Found" }, 404);
	}
	const headers = new Headers();
	object.writeHttpMetadata(headers);
	headers.set("ETag", object.httpEtag);
	// Keys are per-upload (`photos/<id>.<ext>`), so a key's bytes never change.
	headers.set("Cache-Control", "public, max-age=31536000, immutable");
	if (!("body" in object)) {
		// `onlyIf` matched If-None-Match: the caller's copy is current.
		return new Response(null, { status: 304, headers });
	}
	return new Response(object.body, { headers });
});

http.route("/img", img);

http.notFound((ctx) => ctx.json({ error: "Not Found" }, 404));
