import type { Route } from "./+types/index";
import type { GalleryFilter, PhotoPage } from "gallery-ui";
import { cfContext } from "#app/context";
import { log } from "#app/log.server";
import { PageHeader } from "#components/page-header/index";
import { LinkButton } from "#components/ui/buttons/button";
import { imageUrl } from "../../../components/image/url";
import { filterFrom, filterSearch } from "./filter";
import style from "./gallery.module.scss";
import { Gallery } from "gallery-ui";
import { useCallback } from "react";
import { useNavigate } from "react-router";

/** Use the wide content column (see the main layout). */
export const handle = { wide: true };

export function meta() {
	return [
		{ title: "Gallery · Connor Bray" },
		{
			name: "description",
			content: "Birds, nature and other moments that catch my eye.",
		},
	];
}

/** The first page plus the albums and labels to filter by, from the gallery worker. */
export async function loader({ request, context }: Route.LoaderArgs) {
	const { env } = context.get(cfContext);
	const filter = filterFrom(new URL(request.url));
	try {
		const [page, albums, labels] = await Promise.all([
			env.GALLERY.listPhotos(filter),
			env.GALLERY.listAlbums(),
			env.GALLERY.listLabels(),
		]);
		return { filter, page, albums, labels };
	} catch (error) {
		// The gallery falls back to its empty state rather than erroring the page.
		log.error("Couldn't load the gallery", { filter, error });
		const page: PhotoPage = { photos: [], nextCursor: null };
		return { filter, page, albums: [], labels: [] };
	}
}

/**
 * Originals come through `/photos/<key>`. In production, Cloudflare resizes from them, which
 * keeps their C2PA Content Credentials; dev has no resizer, so it serves the originals.
 */
const photoUrl = (key: string) => `/${key}`;
const resize = (src: string, width: number) =>
	imageUrl(src, { width }, !import.meta.env.DEV);

/**
 * ~1 KB, 32px-wide version, blurred by Cloudflare (not CSS, which costs frames while scrolling),
 * shown while each photo loads. Production only: without
 * Cloudflare resizing, the "placeholder" would be the full file.
 */
const placeholder = import.meta.env.DEV
	? undefined
	: (src: string) => imageUrl(src, { width: 32, quality: 40, blur: 2, metadata: "none" });

/** The wide column (110rem) minus gutters; below that, the screen minus gutters. */
const SIZES = {
	size: "105rem",
	sizes: [{ viewport: "(max-width: 110rem)", size: "calc(100vw - 8vw)" }],
};

export default function GalleryRoute({ loaderData }: Route.ComponentProps) {
	const { filter, page, albums, labels } = loaderData;
	const navigate = useNavigate();

	const loadPage = useCallback(
		async (cursor: string): Promise<PhotoPage> => {
			const params = filterSearch(filter);
			params.set("cursor", cursor);
			const response = await fetch(`/gallery/photos?${params}`);
			if (!response.ok) {
				throw new Error(`Gallery page failed: ${response.status}`);
			}
			return response.json<PhotoPage>();
		},
		[filter],
	);
	const onFilterChange = useCallback(
		(next: GalleryFilter) => {
			const search = filterSearch(next).toString();
			void navigate(search ? `?${search}` : ".", { preventScrollReset: true });
		},
		[navigate],
	);

	return (
		<div className={style.gallery}>
			{/* Own view-transition layer: slides down on entering the gallery, up on leaving. */}
			<div className={style.header}>
				<PageHeader
					path="~/gallery"
					title="Gallery"
					description="Birds, nature and other moments that catch my eye."
				/>
			</div>

			<Gallery
				// A new filter starts over from its own first page.
				key={`${filter.album ?? ""}|${filter.label ?? ""}`}
				initialPage={page}
				loadPage={loadPage}
				albums={albums}
				labels={labels}
				filter={filter}
				onFilterChange={onFilterChange}
				photoUrl={photoUrl}
				imageUrl={resize}
				placeholder={placeholder}
				sizes={SIZES}
				empty={
					<div className={style.empty}>
						<p>Photos are on their way. Check back soon.</p>
						<LinkButton to="/projects" variant="secondary">
							Browse projects instead
						</LinkButton>
					</div>
				}
			/>
		</div>
	);
}
