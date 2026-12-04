import type { Route } from "./+types/index";
import type { GalleryFilter, PhotoPage } from "gallery-ui";
import { filterFrom, filterSearch, thumbnail } from "./filter";
import styles from "./gallery.module.css";
import { ImportDialog } from "./import-dialog";
import { UploadDialog } from "./upload-dialog";
import { env } from "cloudflare:workers";
import { Button } from "components";
import { Gallery } from "gallery-ui";
import { useCallback } from "react";
import { Link, useNavigate } from "react-router";
import { AdminPage } from "~/components/admin-page";

export function meta() {
	return [{ title: "Gallery · Admin" }];
}

/** The first page of every photo (unpublished included), with albums and labels to filter by. */
export async function loader({ request }: Route.LoaderArgs) {
	const filter = filterFrom(new URL(request.url));
	const [page, albums, labels] = await Promise.all([
		env.GALLERY.listPhotos(filter),
		env.GALLERY.listAlbums(),
		env.GALLERY.listLabels(),
	]);
	return { filter, page, albums, labels };
}

/** The wide column minus gutters, as on the main site. */
const SIZES = {
	size: "105rem",
	sizes: [{ viewport: "(max-width: 110rem)", size: "calc(100vw - 8vw)" }],
};
const photoUrl = (key: string) => `/${key}`;

export default function GalleryAdmin({ loaderData }: Route.ComponentProps) {
	const { filter, page, albums, labels } = loaderData;
	const navigate = useNavigate();
	const total = albums.length > 0 ? undefined : page.photos.length;

	const loadPage = useCallback(
		async (cursor: string): Promise<PhotoPage> => {
			const params = filterSearch(filter);
			params.set("cursor", cursor);
			const response = await fetch(`/gallery/page?${params}`);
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
		<AdminPage
			wide
			path="~/admin/gallery"
			title="Gallery"
			description={
				total === undefined
					? "Every photo, hidden ones included. Click a photo to edit it."
					: `${total} photo${total === 1 ? "" : "s"}. Click a photo to edit it.`
			}
			actions={
				<>
					<UploadDialog albums={albums} />
					<ImportDialog />
					<Button variant="ghost" render={<Link to="/gallery/albums" />}>
						Albums
					</Button>
				</>
			}
		>
			<Gallery
				key={`${filter.album ?? ""}|${filter.label ?? ""}`}
				initialPage={page}
				loadPage={loadPage}
				albums={albums}
				labels={labels}
				filter={filter}
				onFilterChange={onFilterChange}
				photoUrl={photoUrl}
				imageUrl={thumbnail}
				sizes={SIZES}
				onPhotoClick={(photo) => void navigate(`/gallery/${photo.id}`)}
				caption={(photo) =>
					photo.published
						? (photo.title ?? undefined)
						: `Hidden · ${photo.title ?? photo.alt}`
				}
				empty={
					<div className={styles.empty}>
						<p>No photos yet. Upload some, or import the ones from content-manager.</p>
					</div>
				}
			/>
		</AdminPage>
	);
}
