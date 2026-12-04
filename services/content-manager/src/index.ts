import { log } from "./log";
import { calculateWidth, getImages, getOutputType, isImage, Quality } from "./utils";
import { WorkerEntrypoint } from "cloudflare:workers";

export class Entrypoint extends WorkerEntrypoint<Env> {
	/**
	 * Default HTTP Handler
	 */
	override async fetch(request: Request): Promise<Response> {
		try {
			// console.log(request);
			// if (forbiddenReferer(request)) {
			// 	return new Response("Forbidden", { status: 403 });
			// }

			/* Get path key from URL */
			const key = new URL(request.url).pathname.replace("/", "");

			/* If no key is provided, return a list of images */
			if (key === "list") {
				return getImages(this.env);
			}

			/* Get size parameter from URL */
			const size = new URL(request.url).searchParams.get("size");
			const width = calculateWidth(size);

			/* Return 404 if not found */
			const object = await this.env.BUCKET.get(key, {});
			if (!object) {
				return new Response("Not Found", { status: 404 });
			}

			// Get content type of the object
			const contentType = object.httpMetadata?.contentType || "application/octet-stream";

			// `?size=original` serves the stored bytes untouched. Re-encoding with the Images
			// binding strips C2PA Content Credentials, so this is the source Cloudflare's
			// resizer (`/cdn-cgi/image`) should use when credentials need to survive.
			if (size === "original") {
				return new Response(object.body, {
					headers: {
						"Content-Type": contentType,
						ETag: object.httpEtag,
						"Cache-Control": "public, max-age=86400",
					},
				});
			}

			// Vector images are served as stored: the Images binding would rasterize them.
			if (contentType.startsWith("image/svg+xml")) {
				return new Response(object.body, {
					headers: {
						"Content-Type": contentType,
						ETag: object.httpEtag,
						"Cache-Control": "public, max-age=86400",
						// Opened directly, an SVG is a document; never let it run script.
						"Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
						"X-Content-Type-Options": "nosniff",
					},
				});
			}

			if (isImage(contentType)) {
				const transformer = this.env.IMAGES.input(object.body);
				transformer.transform({
					background: "#000000",
					fit: "contain",
					sharpen: 1,
					width: width,
				});
				const output = await transformer.output({
					quality: Quality.Medium,
					format: getOutputType(request),
				});
				return output.response();
			}
			return new Response(object.body, {
				headers: {
					"Content-Type": contentType,
				},
			});
		} catch (error) {
			log.error("Request failed", { error });
			return new Response("Internal Server Error", { status: 500 });
		}
	}
}

export default Entrypoint;
