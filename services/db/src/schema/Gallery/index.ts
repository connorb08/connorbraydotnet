import type { Generated } from "kysely";

/** A photo; the file itself lives in the `gallery` worker's R2 bucket under `Key`. */
export type Photo = {
	/** UUID7 */
	Id: string;
	/** R2 key in the `gallery` bucket, e.g. `photos/<id>.jpg`. */
	Key: string;
	/** Where it was imported from (content-manager's R2 key), so imports run once. */
	Source: string | null;
	ContentType: string;
	/** Bytes. */
	Size: number;
	Width: number;
	Height: number;
	Alt: string;
	Title: string | null;
	Description: string | null;
	/** ISO 8601, from EXIF. */
	TakenAt: string | null;
	/** ISO 8601. */
	UploadedAt: string;
	/** `TakenAt`, else `UploadedAt`: the gallery's sort order (newest first). */
	SortAt: string;
	/** JSON `Exif` (see gallery-ui/types). */
	Exif: string | null;
	/** 1 = shown on the site, 0 = admin only. */
	Published: Generated<number>;
};

export type Album = {
	Id: string;
	Slug: string;
	Title: string;
	Description: string | null;
	/** Chosen cover; `null` uses the album's newest photo. */
	CoverPhotoId: string | null;
	Position: Generated<number>;
};

export type PhotoAlbum = {
	PhotoId: string;
	AlbumId: string;
};

export type Label = {
	Id: string;
	Slug: string;
	Name: string;
};

export type PhotoLabel = {
	PhotoId: string;
	LabelId: string;
};
