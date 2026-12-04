import { getFromCache, putInCache } from "./img/cache";
import { getWidth, isSize } from "./img/utils";
import { Hono } from "hono";

const app = new Hono<{ Bindings: CloudflareBindings }>();

/** A resized photo (Images binding), cached at the edge. Used for admin thumbnails. */
app.get("/:key{.+}", async (ctx) => {
	const { key } = ctx.req.param();
	const size = ctx.req.query("size") || "default";
	if (!isSize(size)) {
		return ctx.json({ error: "Invalid parameters" }, 400);
	}

	const cachedResponse = await getFromCache(ctx.req.raw);
	if (cachedResponse) {
		return cachedResponse;
	}

	const img = await ctx.env.BUCKET.get(key, {});
	if (img === null) {
		return ctx.json({ error: "Not Found" }, 404);
	}
	if (!img.httpMetadata?.contentType?.startsWith("image/")) {
		return ctx.json({ error: "Not an image" }, 500);
	}

	const accept = ctx.req.header("accept") || "";
	const format = accept.includes("image/avif")
		? "avif"
		: accept.includes("image/webp")
			? "webp"
			: "jpeg";
	const out = await ctx.env.IMAGES.input(img.body)
		.transform({ width: getWidth(size), fit: "scale-down", sharpen: 0.5 })
		.output({ format: `image/${format}`, quality: 80 });

	const response = new Response(out.image(), {
		headers: {
			"Content-Type": out.contentType(),
			"Cache-Control": "public, max-age=31536000, immutable",
			Vary: "Accept",
		},
	});
	ctx.executionCtx.waitUntil(putInCache(ctx.req.raw, response.clone()));
	return response;
});

export default app;
