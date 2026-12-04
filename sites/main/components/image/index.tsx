import type { ImageFit } from "./url";
import type { ImgHTMLAttributes } from "react";
import { densitySrcSet, imageUrl, widthSrcSet } from "./url";

/** Local dev (vite) has no Cloudflare in front of it, so serve the originals there. */
const TRANSFORM = !import.meta.env.DEV;

type ImageProps = Omit<
	ImgHTMLAttributes<HTMLImageElement>,
	"src" | "srcSet" | "width" | "height"
> & {
	src: string;
	alt: string;
	/** Rendered width in CSS pixels (also the base size requested from Cloudflare). */
	width: number;
	height?: number;
	quality?: number;
	fit?: ImageFit;
	/**
	 * For fluid images: candidate widths, used with `sizes`. Without it the image is treated
	 * as fixed-size and gets 1x/2x/3x versions instead.
	 */
	widths?: readonly number[];
	/** Above-the-fold image: load eagerly and at high priority. */
	priority?: boolean;
};

function srcSet(
	src: string,
	options: { width: number; height?: number; quality?: number; fit?: ImageFit },
	widths?: readonly number[],
) {
	if (!TRANSFORM) {
		return undefined;
	}
	const { width: _, ...rest } = options;
	return widths ? widthSrcSet(src, widths, rest) : densitySrcSet(src, options);
}

/**
 * `<img>` served through Cloudflare Image Transformations: resized for the screen it's on
 * and converted to AVIF/WebP where the browser supports it.
 */
export function Image({
	src,
	alt,
	width,
	height,
	quality,
	fit,
	widths,
	sizes,
	priority = false,
	...props
}: ImageProps) {
	const options = { width, height, quality, fit };
	return (
		<img
			{...props}
			src={imageUrl(src, options, TRANSFORM)}
			srcSet={srcSet(src, options, widths)}
			sizes={TRANSFORM && widths ? sizes : undefined}
			alt={alt}
			width={width}
			height={height}
			loading={priority ? "eager" : "lazy"}
			fetchPriority={priority ? "high" : undefined}
			decoding="async"
		/>
	);
}
