export type ImageFit = "scale-down" | "contain" | "cover" | "crop" | "pad";

export type ImageOptions = {
	width: number;
	height?: number;
	/** 1–100. */
	quality?: number;
	fit?: ImageFit;
	/** Device pixel ratio; Cloudflare multiplies width/height by it. */
	dpr?: number;
	/** Gaussian blur radius, 1–250 (applied at the output size). */
	blur?: number;
	/**
	 * What metadata to keep. Cloudflare's default, `copyright`, keeps C2PA Content Credentials
	 * (when the zone's "Preserve Content Credentials" setting is on); `none` strips everything.
	 */
	metadata?: "keep" | "copyright" | "none";
};

/** Images Cloudflare can't (or needn't) transform. */
function passthrough(src: string) {
	return /\.svg(?:$|\?)/i.test(src) || src.startsWith("data:") || src.startsWith("blob:");
}

/**
 * Builds a Cloudflare Image Transformations URL (`/cdn-cgi/image/<options>/<source>`).
 * `format=auto` serves AVIF/WebP to browsers that support them. Returns `src` unchanged
 * when `enabled` is false (local dev has no `/cdn-cgi`) or for SVG/data URLs.
 */
export function imageUrl(src: string, options: ImageOptions, enabled = true): string {
	if (!enabled || passthrough(src)) {
		return src;
	}
	const params = [
		`width=${Math.round(options.width)}`,
		options.height === undefined ? undefined : `height=${Math.round(options.height)}`,
		options.dpr === undefined || options.dpr === 1 ? undefined : `dpr=${options.dpr}`,
		options.fit === undefined ? undefined : `fit=${options.fit}`,
		options.blur === undefined ? undefined : `blur=${Math.round(options.blur)}`,
		options.metadata === undefined ? undefined : `metadata=${options.metadata}`,
		`quality=${options.quality ?? 80}`,
		"format=auto",
	].filter(Boolean);
	// Same-site paths drop the leading slash; absolute URLs are passed through whole.
	const source = /^https?:\/\//.test(src) ? src : src.replace(/^\//, "");
	return `/cdn-cgi/image/${params.join(",")}/${source}`;
}

/** `srcset` for a fixed-size image: the same box at 1x, 2x and 3x pixel density. */
export function densitySrcSet(
	src: string,
	options: ImageOptions,
	enabled = true,
): string {
	return [1, 2, 3]
		.map((dpr) => `${imageUrl(src, { ...options, dpr }, enabled)} ${dpr}x`)
		.join(", ");
}

/** `srcset` for a fluid image: one candidate per width, picked by the browser using `sizes`. */
export function widthSrcSet(
	src: string,
	widths: readonly number[],
	options: Omit<ImageOptions, "width"> = {},
	enabled = true,
): string {
	return widths
		.map((width) => `${imageUrl(src, { ...options, width }, enabled)} ${width}w`)
		.join(", ");
}
