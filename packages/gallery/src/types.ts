/**
 * The gallery's data contract, shared by the `gallery` worker, the main site and the admin
 * site. Plain data only (no React), so workers can import it.
 */

/** Camera settings read from a photo's EXIF when it's uploaded. Location is never kept. */
export interface Exif {
	make?: string;
	model?: string;
	lens?: string;
	/** Millimetres. */
	focalLength?: number;
	/** 35mm-equivalent focal length, in millimetres. */
	focalLength35?: number;
	/** f-number, e.g. 5.6. */
	aperture?: number;
	/** Seconds, e.g. 0.002 for 1/500 s. */
	exposureTime?: number;
	iso?: number;
	/** Stops, e.g. -0.7. */
	exposureCompensation?: number;
	/** Whether the flash fired. */
	flash?: boolean;
	software?: string;
	/** When the shutter fired: ISO 8601, with an offset if the camera recorded one. */
	takenAt?: string;
}

export interface Photo {
	id: string;
	/** Storage key; serve it through the host's photo route. */
	key: string;
	width: number;
	height: number;
	alt: string;
	title: string | null;
	description: string | null;
	/** `exif.takenAt` if the camera recorded it. */
	takenAt: string | null;
	uploadedAt: string;
	exif: Exif | null;
	/** Album slugs. */
	albums: string[];
	/** Label slugs. */
	labels: string[];
	/** Unpublished photos only appear in the admin site. */
	published: boolean;
}

export interface Album {
	slug: string;
	title: string;
	description: string | null;
	/** Storage key of the cover photo: the one chosen, else the album's newest. */
	coverKey: string | null;
	/** Published photos in the album. */
	photoCount: number;
	/** Albums sort by this, then title. */
	position: number;
}

export interface Label {
	slug: string;
	name: string;
	/** Published photos with the label. */
	photoCount: number;
}

/** Photos newest first (by when they were taken, else uploaded), one page at a time. */
export interface PhotoQuery {
	album?: string;
	label?: string;
	/** `nextCursor` from the previous page; leave out for the first page. */
	cursor?: string;
	/** @default 24, at most 100 */
	limit?: number;
}

export interface PhotoPage {
	photos: Photo[];
	/** Pass back as `cursor` for the next page; `null` when there are no more. */
	nextCursor: string | null;
}

/** Editable fields of a photo. Labels are names; unknown ones are created. */
export interface PhotoInput {
	title?: string | null;
	alt?: string;
	description?: string | null;
	published?: boolean;
	/** Album slugs; replaces the photo's albums. */
	albums?: string[];
	/** Label names; replaces the photo's labels. */
	labels?: string[];
}

export interface AlbumInput {
	slug: string;
	title: string;
	description?: string | null;
	/** Photo ID of the cover, or `null` for the album's newest photo. */
	coverPhotoId?: string | null;
	position?: number;
}

/** A file handed to the admin upload method. */
export interface UploadFile {
	name: string;
	type: string;
	bytes: ArrayBuffer;
}

/** Progress of the one-time import from content-manager's `gallery/` folder. */
export interface ImportResult {
	imported: number;
	skipped: number;
	failed: string[];
	/** Photos still to import; call again until it's 0. */
	remaining: number;
}

export const DEFAULT_PAGE_SIZE = 24;
export const MAX_PAGE_SIZE = 100;
/** Workers RPC caps a call at 32 MiB; leave room for the rest of the message. */
export const MAX_UPLOAD_BYTES = 30 * 1024 * 1024;

/** "Great blue heron!" -> "great-blue-heron" */
export function slugify(value: string): string {
	return value
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
}
