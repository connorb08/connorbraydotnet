import type { GalleryFilter } from "gallery-ui";

/** The gallery filter in a URL: `?album=birds&label=heron`. */
export function filterFrom(url: URL): GalleryFilter {
	const album = url.searchParams.get("album") || undefined;
	const label = url.searchParams.get("label") || undefined;
	return { album, label };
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
