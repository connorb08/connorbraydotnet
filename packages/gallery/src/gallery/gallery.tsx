import type { Album, Label, Photo, PhotoPage } from "../types";
import type { GalleryPhoto } from "components";
import type { ReactNode } from "react";
import styles from "./gallery.module.css";
import { PhotoDetails } from "./photo-details";
import { Lightbox, PhotoGallery } from "components";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export interface GalleryFilter {
	album?: string;
	label?: string;
}

export interface GalleryProps {
	/** The first page for `filter`, usually loaded on the server. */
	initialPage: PhotoPage;
	/** Fetches the page after `cursor` for the current filter. */
	loadPage: (cursor: string) => Promise<PhotoPage>;
	albums: readonly Album[];
	labels: readonly Label[];
	filter: GalleryFilter;
	/** Called with the new filter; the host loads its first page (e.g. by navigating). */
	onFilterChange: (filter: GalleryFilter) => void;
	/** URL of a photo's original file, from its storage key. */
	photoUrl: (key: string) => string;
	/** Resizer for the grid and viewer, as PhotoGallery's `imageUrl`. */
	imageUrl?: (src: string, width: number) => string;
	/** Tiny blurred placeholder, as PhotoGallery's `placeholder`. */
	placeholder?: (src: string) => string;
	sizes?: Parameters<typeof PhotoGallery>[0]["sizes"];
	/** Shown when there are no photos at all. */
	empty?: ReactNode;
	/**
	 * Handles a click on a photo instead of opening the viewer, e.g. to open an editor.
	 * @default opens the viewer with the photo's details
	 */
	onPhotoClick?: (photo: Photo, index: number) => void;
	/** The caption shown on hover. @default the photo's title */
	caption?: (photo: Photo) => string | undefined;
}

/** Starts fetching the next page this far before the end of the grid scrolls into view. */
const PREFETCH_MARGIN = "1200px 0px";

/**
 * A filterable photo grid that loads more photos as you scroll (with a "Load more" button
 * as a fallback), and a viewer with each photo's details and camera settings.
 *
 * Render it with `key` set to the filter, so a new filter starts from its own first page.
 */
export function Gallery({
	initialPage,
	loadPage,
	albums,
	labels,
	filter,
	onFilterChange,
	photoUrl,
	imageUrl,
	placeholder,
	sizes,
	empty,
	onPhotoClick,
	caption,
}: GalleryProps) {
	const [photos, setPhotos] = useState<Photo[]>(initialPage.photos);
	const [cursor, setCursor] = useState(initialPage.nextCursor);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [open, setOpen] = useState<number | null>(null);
	const sentinel = useRef<HTMLDivElement>(null);
	// Guards against a second request while one is in flight (state updates lag a frame).
	const inFlight = useRef(false);

	const loadMore = useCallback(async () => {
		if (!cursor || inFlight.current) {
			return;
		}
		inFlight.current = true;
		setLoading(true);
		setError(null);
		try {
			const page = await loadPage(cursor);
			setPhotos((current) => {
				const seen = new Set(current.map((photo) => photo.id));
				return [...current, ...page.photos.filter((photo) => !seen.has(photo.id))];
			});
			setCursor(page.nextCursor);
		} catch {
			setError("Couldn't load more photos.");
		} finally {
			inFlight.current = false;
			setLoading(false);
		}
	}, [cursor, loadPage]);

	// Infinite scroll: load the next page as the end of the grid approaches. Stops after an
	// error, so a failing request isn't retried in a loop; the button retries instead.
	useEffect(() => {
		const node = sentinel.current;
		if (!node || !cursor || error || typeof IntersectionObserver === "undefined") {
			return undefined;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) {
					void loadMore();
				}
			},
			{ rootMargin: PREFETCH_MARGIN },
		);
		observer.observe(node);
		return () => observer.disconnect();
	}, [cursor, error, loadMore]);

	const galleryPhotos: GalleryPhoto[] = useMemo(
		() =>
			photos.map((photo) => ({
				key: photo.id,
				src: photoUrl(photo.key),
				width: photo.width,
				height: photo.height,
				alt: photo.alt,
				title: caption ? caption(photo) : (photo.title ?? undefined),
			})),
		[photos, photoUrl, caption],
	);

	const setFilter = (next: GalleryFilter) => {
		setOpen(null);
		onFilterChange(next);
	};
	const hasFilters = albums.length > 0 || labels.length > 1;
	const filtered = Boolean(filter.album || filter.label);

	return (
		<div className={styles.gallery}>
			{hasFilters && (
				<div className={styles.filters}>
					{albums.length > 0 && (
						<FilterGroup
							legend="Album"
							options={albums.map((album) => ({
								value: album.slug,
								name: album.title,
								count: album.photoCount,
							}))}
							selected={filter.album}
							onSelect={(album) => setFilter({ ...filter, album })}
						/>
					)}
					{labels.length > 1 && (
						<FilterGroup
							legend="Label"
							options={labels.map((label) => ({
								value: label.slug,
								name: label.name,
								count: label.photoCount,
							}))}
							selected={filter.label}
							onSelect={(label) => setFilter({ ...filter, label })}
						/>
					)}
				</div>
			)}

			{photos.length === 0 ? (
				filtered ? (
					<p className={styles.status}>
						No photos match.{" "}
						<button type="button" className={styles.link} onClick={() => setFilter({})}>
							Show all photos
						</button>
					</p>
				) : (
					empty
				)
			) : (
				<>
					<PhotoGallery
						photos={galleryPhotos}
						imageUrl={imageUrl}
						placeholder={placeholder}
						sizes={sizes}
						onPhotoClick={(index) => {
							const photo = photos[index];
							if (onPhotoClick && photo) {
								onPhotoClick(photo, index);
							} else {
								setOpen(index);
							}
						}}
					/>
					{!onPhotoClick && (
						<Lightbox
							photos={galleryPhotos}
							index={open}
							onIndexChange={(index) => {
								setOpen(index);
								// Stepping onto the last loaded photo fetches the next page.
								if (index !== null && index >= photos.length - 2) {
									void loadMore();
								}
							}}
							imageUrl={imageUrl}
							renderDetails={(index) => {
								const photo = photos[index];
								return photo ? (
									<PhotoDetails photo={photo} albums={albums} labels={labels} />
								) : null;
							}}
						/>
					)}
				</>
			)}

			<div ref={sentinel} className={styles.footer}>
				<p className={styles.status} aria-live="polite">
					{loading ? "Loading more photos…" : (error ?? "")}
				</p>
				{cursor && !loading && (
					<button type="button" className={styles.more} onClick={() => void loadMore()}>
						{error ? "Try again" : "Load more"}
					</button>
				)}
			</div>
		</div>
	);
}

interface FilterOption {
	value: string;
	name: string;
	count: number;
}

function FilterGroup({
	legend,
	options,
	selected,
	onSelect,
}: {
	legend: string;
	options: FilterOption[];
	selected: string | undefined;
	onSelect: (value: string | undefined) => void;
}) {
	return (
		<fieldset className={styles.group}>
			<legend className={styles.group__legend}>{legend}</legend>
			<button
				type="button"
				className={styles.chip}
				aria-pressed={selected === undefined}
				onClick={() => onSelect(undefined)}
			>
				All
			</button>
			{options.map((option) => (
				<button
					key={option.value}
					type="button"
					className={styles.chip}
					aria-pressed={option.value === selected}
					onClick={() => onSelect(option.value === selected ? undefined : option.value)}
				>
					{option.name}
					<span className={styles.chip__count}>{option.count}</span>
				</button>
			))}
		</fieldset>
	);
}
