import type { GalleryFilter } from "gallery-ui";

/** The gallery filter in a URL: `?album=birds&label=heron`. */
export function filterFrom(url: URL): GalleryFilter {
	return {
		album: url.searchParams.get("album") || undefined,
		label: url.searchParams.get("label") || undefined,
	};
}

export function filterSearch(filter: GalleryFilter): URLSearchParams {
	const params = new URLSearchParams();
	if (filter.album) {
		params.set("album", filter.album);
	}
	if (filter.label) {
		params.set("label", filter.label);
	}
	return params;
}

/** The admin image route's sizes (the gallery worker's `/img` widths). */
export function thumbnail(src: string, width: number): string {
	const size = width <= 200 ? "sm" : width <= 400 ? "md" : width <= 800 ? "lg" : "xl";
	return `${src}?size=${size}`;
}
