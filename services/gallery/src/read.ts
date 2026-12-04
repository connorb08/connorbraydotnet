import type { GalleryDb } from "./db";
import type { Database } from "db/schema";
import type { Album, Exif, Label, Photo, PhotoPage, PhotoQuery } from "gallery-ui/types";
import type { Selectable } from "kysely";
import { decodeCursor, encodeCursor } from "./cursor";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "gallery-ui/types";

type PhotoRow = Selectable<Database["Gallery_Photo"]>;

/** Who's asking: the public site only ever sees published photos. */
export interface Visibility {
	includeUnpublished: boolean;
}

function pageSize(limit: number | undefined): number {
	if (limit === undefined || !Number.isFinite(limit)) {
		return DEFAULT_PAGE_SIZE;
	}
	return Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(limit)));
}

function isExif(value: unknown): value is Exif {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseExif(value: string | null): Exif | null {
	if (!value) {
		return null;
	}
	try {
		const parsed: unknown = JSON.parse(value);
		return isExif(parsed) ? parsed : null;
	} catch {
		return null;
	}
}

/** Album and label slugs for the given photos, two queries for the whole page. */
async function relations(db: GalleryDb, ids: string[]) {
	const albums = new Map<string, string[]>();
	const labels = new Map<string, string[]>();
	if (ids.length === 0) {
		return { albums, labels };
	}
	const [albumRows, labelRows] = await Promise.all([
		db
			.selectFrom("Gallery_PhotoAlbum as pa")
			.innerJoin("Gallery_Album as a", "a.Id", "pa.AlbumId")
			.where("pa.PhotoId", "in", ids)
			.select(["pa.PhotoId", "a.Slug"])
			.orderBy("a.Position")
			.orderBy("a.Title")
			.execute(),
		db
			.selectFrom("Gallery_PhotoLabel as pl")
			.innerJoin("Gallery_Label as l", "l.Id", "pl.LabelId")
			.where("pl.PhotoId", "in", ids)
			.select(["pl.PhotoId", "l.Slug"])
			.orderBy("l.Name")
			.execute(),
	]);
	for (const row of albumRows) {
		albums.set(row.PhotoId, [...(albums.get(row.PhotoId) ?? []), row.Slug]);
	}
	for (const row of labelRows) {
		labels.set(row.PhotoId, [...(labels.get(row.PhotoId) ?? []), row.Slug]);
	}
	return { albums, labels };
}

async function toPhotos(db: GalleryDb, rows: PhotoRow[]): Promise<Photo[]> {
	const { albums, labels } = await relations(
		db,
		rows.map((row) => row.Id),
	);
	return rows.map((row) => ({
		id: row.Id,
		key: row.Key,
		width: row.Width,
		height: row.Height,
		alt: row.Alt,
		title: row.Title,
		description: row.Description,
		takenAt: row.TakenAt,
		uploadedAt: row.UploadedAt,
		exif: parseExif(row.Exif),
		albums: albums.get(row.Id) ?? [],
		labels: labels.get(row.Id) ?? [],
		published: row.Published === 1,
	}));
}

/** One page of photos, newest first, optionally filtered to an album and/or label. */
export async function listPhotos(
	db: GalleryDb,
	query: PhotoQuery,
	{ includeUnpublished }: Visibility,
): Promise<PhotoPage> {
	const limit = pageSize(query.limit);
	const cursor = decodeCursor(query.cursor);
	let select = db.selectFrom("Gallery_Photo as p").selectAll("p");
	if (!includeUnpublished) {
		select = select.where("p.Published", "=", 1);
	}
	if (query.album) {
		const album = query.album;
		select = select.where((eb) =>
			eb.exists(
				eb
					.selectFrom("Gallery_PhotoAlbum as pa")
					.innerJoin("Gallery_Album as a", "a.Id", "pa.AlbumId")
					.whereRef("pa.PhotoId", "=", "p.Id")
					.where("a.Slug", "=", album)
					.select("pa.PhotoId"),
			),
		);
	}
	if (query.label) {
		const label = query.label;
		select = select.where((eb) =>
			eb.exists(
				eb
					.selectFrom("Gallery_PhotoLabel as pl")
					.innerJoin("Gallery_Label as l", "l.Id", "pl.LabelId")
					.whereRef("pl.PhotoId", "=", "p.Id")
					.where("l.Slug", "=", label)
					.select("pl.PhotoId"),
			),
		);
	}
	if (cursor) {
		select = select.where((eb) =>
			eb.or([
				eb("p.SortAt", "<", cursor.sortAt),
				eb.and([eb("p.SortAt", "=", cursor.sortAt), eb("p.Id", "<", cursor.id)]),
			]),
		);
	}
	// One extra row tells whether there's another page.
	const rows = await select
		.orderBy("p.SortAt", "desc")
		.orderBy("p.Id", "desc")
		.limit(limit + 1)
		.execute();
	const page = rows.slice(0, limit);
	const last = page.at(-1);
	return {
		photos: await toPhotos(db, page),
		nextCursor:
			rows.length > limit && last
				? encodeCursor({ sortAt: last.SortAt, id: last.Id })
				: null,
	};
}

export async function getPhoto(
	db: GalleryDb,
	id: string,
	{ includeUnpublished }: Visibility,
): Promise<Photo | null> {
	let select = db.selectFrom("Gallery_Photo").selectAll().where("Id", "=", id);
	if (!includeUnpublished) {
		select = select.where("Published", "=", 1);
	}
	const row = await select.executeTakeFirst();
	return row ? ((await toPhotos(db, [row]))[0] ?? null) : null;
}

/** Albums by position then title; the public site only sees albums with published photos. */
export async function listAlbums(
	db: GalleryDb,
	{ includeUnpublished }: Visibility,
): Promise<Album[]> {
	const published = includeUnpublished ? [0, 1] : [1];
	const rows = await db
		.selectFrom("Gallery_Album as a")
		.select(["a.Slug", "a.Title", "a.Description", "a.Position"])
		.select((eb) => [
			eb
				.selectFrom("Gallery_PhotoAlbum as pa")
				.innerJoin("Gallery_Photo as p", "p.Id", "pa.PhotoId")
				.whereRef("pa.AlbumId", "=", "a.Id")
				.where("p.Published", "in", published)
				.select((inner) => inner.fn.countAll<number>().as("Count"))
				.as("PhotoCount"),
			eb.fn
				.coalesce(
					eb
						.selectFrom("Gallery_Photo as c")
						.whereRef("c.Id", "=", "a.CoverPhotoId")
						.where("c.Published", "in", published)
						.select("c.Key"),
					eb
						.selectFrom("Gallery_PhotoAlbum as pa")
						.innerJoin("Gallery_Photo as p", "p.Id", "pa.PhotoId")
						.whereRef("pa.AlbumId", "=", "a.Id")
						.where("p.Published", "in", published)
						.orderBy("p.SortAt", "desc")
						.limit(1)
						.select("p.Key"),
				)
				.as("CoverKey"),
		])
		.orderBy("a.Position")
		.orderBy("a.Title")
		.execute();
	return rows
		.map((row) => ({
			slug: row.Slug,
			title: row.Title,
			description: row.Description,
			coverKey: row.CoverKey ?? null,
			photoCount: row.PhotoCount ?? 0,
			position: row.Position,
		}))
		.filter((album) => includeUnpublished || album.photoCount > 0);
}

export async function listLabels(
	db: GalleryDb,
	{ includeUnpublished }: Visibility,
): Promise<Label[]> {
	const published = includeUnpublished ? [0, 1] : [1];
	const rows = await db
		.selectFrom("Gallery_Label as l")
		.select(["l.Slug", "l.Name"])
		.select((eb) =>
			eb
				.selectFrom("Gallery_PhotoLabel as pl")
				.innerJoin("Gallery_Photo as p", "p.Id", "pl.PhotoId")
				.whereRef("pl.LabelId", "=", "l.Id")
				.where("p.Published", "in", published)
				.select((inner) => inner.fn.countAll<number>().as("Count"))
				.as("PhotoCount"),
		)
		.orderBy("l.Name")
		.execute();
	return rows
		.map((row) => ({
			slug: row.Slug,
			name: row.Name,
			photoCount: row.PhotoCount ?? 0,
		}))
		.filter((label) => includeUnpublished || label.photoCount > 0);
}
