import type {
	Photo,
	RenderExtras,
	RenderImage,
	ResponsiveSizes,
} from "react-photo-album";
import { cx } from "../../utils";
import { ProgressiveImage } from "../progressive-image/progressive-image";
import styles from "./photo-gallery.module.css";
import { useMemo } from "react";
import { ColumnsPhotoAlbum, MasonryPhotoAlbum, RowsPhotoAlbum } from "react-photo-album";
import "react-photo-album/columns.css";
import "react-photo-album/masonry.css";
import "react-photo-album/rows.css";
import SSR from "react-photo-album/ssr";

export type PhotoGalleryLayout = "rows" | "columns" | "masonry";

export interface GalleryPhoto {
	/** Full-size image URL. */
	src: string;
	/** Intrinsic width in pixels (only the aspect ratio matters). */
	width: number;
	/** Intrinsic height in pixels. */
	height: number;
	alt: string;
	/** Optional caption, shown on hover and used as the tooltip. */
	title?: string;
	/** Stable React key; defaults to `src`. */
	key?: string;
}

export interface PhotoGalleryProps {
	photos: readonly GalleryPhoto[];
	/** @default "rows" */
	layout?: PhotoGalleryLayout;
	/**
	 * Builds a resized image URL, e.g. for an image CDN. When set, every photo gets a `srcset`
	 * with one candidate per entry in `widths`, so the browser downloads only what it needs.
	 */
	imageUrl?: (src: string, width: number) => string;
	/**
	 * Builds a tiny version of a photo (e.g. 32px wide), shown blurred while the real one loads.
	 */
	placeholder?: (src: string) => string;
	/** Candidate widths for `imageUrl`. @default [320, 480, 640, 960, 1280, 1920] */
	widths?: readonly number[];
	/** How wide the gallery renders, for `sizes`. @default { size: "100vw" } */
	sizes?: ResponsiveSizes;
	/**
	 * How many leading photos get `fetchpriority="high"`, since they're likely on screen at
	 * first paint. They stay `loading="lazy"`: the server renders a copy of the layout per
	 * breakpoint, each with its own `sizes`, and eager images would download in hidden copies.
	 * @default 3
	 */
	priority?: number;
	/** Makes each photo a button; use it to open a lightbox. */
	onPhotoClick?: (index: number, photo: GalleryPhoto) => void;
	className?: string;
}

const DEFAULT_WIDTHS = [320, 480, 640, 960, 1280, 1920];
/** Container widths where the layout changes. Also used to render each one on the server. */
const BREAKPOINTS = [360, 600, 900, 1200];

const spacing = (width: number) => (width < 600 ? 6 : 10);
const targetRowHeight = (width: number) => (width < 600 ? 150 : width < 900 ? 210 : 270);
const columns = (width: number) => (width < 600 ? 2 : width < 900 ? 3 : 4);

type AlbumPhoto = Photo & {
	source: GalleryPhoto;
	placeholder?: string;
	fetchPriority?: "high";
};

const DEFAULT_SIZES: ResponsiveSizes = { size: "100vw" };

/** Hover caption, rendered inside each photo's wrapper. */
/** Each photo's `<img>`, swapped for one that fades in over its blurred placeholder. */
const renderImage: RenderImage<AlbumPhoto> = (props, { photo }) => (
	<ProgressiveImage
		{...props}
		alt={props.alt ?? ""}
		placeholder={photo.placeholder}
		fetchPriority={photo.fetchPriority}
	/>
);

const renderCaption: RenderExtras<AlbumPhoto> = (_, { photo }) =>
	photo.title ? <span className={styles.caption}>{photo.title}</span> : null;

/** A responsive photo grid (justified rows, columns or masonry) built on react-photo-album. */
export function PhotoGallery({
	photos,
	layout = "rows",
	imageUrl,
	placeholder,
	widths = DEFAULT_WIDTHS,
	sizes = DEFAULT_SIZES,
	priority = 3,
	onPhotoClick,
	className,
}: PhotoGalleryProps) {
	const albumPhotos = useMemo(
		(): AlbumPhoto[] =>
			photos.map((photo, index) => ({
				key: photo.key ?? photo.src,
				src: imageUrl ? imageUrl(photo.src, Math.min(960, photo.width)) : photo.src,
				width: photo.width,
				height: photo.height,
				alt: photo.alt,
				title: photo.title,
				label: photo.title ?? photo.alt,
				srcSet: imageUrl
					? widths
							.filter((width) => width <= photo.width)
							.map((width) => ({
								src: imageUrl(photo.src, width),
								width,
								height: Math.round((photo.height / photo.width) * width),
							}))
					: undefined,
				source: photo,
				placeholder: placeholder?.(photo.src),
				fetchPriority: index < priority ? "high" : undefined,
			})),
		[photos, imageUrl, placeholder, widths, priority],
	);

	const common = {
		photos: albumPhotos,
		spacing,
		sizes,
		breakpoints: BREAKPOINTS,
		onClick: onPhotoClick
			? ({ index, photo }: { index: number; photo: AlbumPhoto }) =>
					onPhotoClick(index, photo.source)
			: undefined,
		componentsProps: {
			container: { className: cx(styles.gallery, className) },
			image: { loading: "lazy" as const, decoding: "async" as const, draggable: false },
		},
		render: { image: renderImage, extras: renderCaption },
	};

	let album;
	if (layout === "columns") {
		album = <ColumnsPhotoAlbum {...common} columns={columns} />;
	} else if (layout === "masonry") {
		album = <MasonryPhotoAlbum {...common} columns={columns} />;
	} else {
		album = <RowsPhotoAlbum {...common} targetRowHeight={targetRowHeight} />;
	}

	// Server-renders every breakpoint's layout so there's no reflow on hydration.
	return <SSR breakpoints={BREAKPOINTS}>{album}</SSR>;
}
