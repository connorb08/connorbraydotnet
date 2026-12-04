import type { GalleryDb } from "./db";
import type { AlbumInput, Photo, PhotoInput, UploadFile } from "gallery-ui/types";
import { batch } from "./db";
import { readExif } from "./exif";
import { uuid7 } from "./ids";
import { getPhoto } from "./read";
import { MAX_UPLOAD_BYTES, slugify } from "gallery-ui/types";

const EXTENSIONS: Record<string, string> = {
	"image/jpeg": "jpg",
	"image/png": "png",
	"image/webp": "webp",
	"image/avif": "avif",
	"image/heic": "heic",
	"image/heif": "heif",
	"image/tiff": "tif",
};

export class GalleryError extends Error {
	override name = "GalleryError";
}

/** "great-blue_heron.jpg" -> "Great blue heron" */
export function humanize(fileName: string): string {
	const words = fileName
		.replace(/\.[^.]+$/, "")
		.replace(/[-_]+/g, " ")
		.trim();
	return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Pixel size as displayed: the Images binding's, rotated when EXIF says the pixels are. */
async function measure(
	env: CloudflareBindings,
	bytes: ArrayBuffer,
	read: Awaited<ReturnType<typeof readExif>>,
) {
	let size: { width: number; height: number } | undefined;
	try {
		const info = await env.IMAGES.info(new Blob([bytes]).stream());
		if ("width" in info) {
			size = { width: info.width, height: info.height };
		}
	} catch {
		// Fall back to the EXIF pixel size below.
	}
	if (!size && read.width && read.height) {
		size = { width: read.width, height: read.height };
	}
	if (!size) {
		throw new GalleryError("Couldn't read the image's size.");
	}
	const rotated =
		read.orientation !== undefined && read.orientation >= 5 && read.orientation <= 8;
	return rotated ? { width: size.height, height: size.width } : size;
}

export interface CreateOptions {
	/** Set when importing, so a photo keeps its original upload time and imports run once. */
	uploadedAt?: string;
	source?: string;
}

/** Stores the file, reads its EXIF and size, and records it. */
export async function createPhoto(
	env: CloudflareBindings,
	db: GalleryDb,
	file: UploadFile,
	input: PhotoInput,
	options: CreateOptions = {},
): Promise<Photo> {
	const extension = EXTENSIONS[file.type];
	if (!extension) {
		throw new GalleryError(
			`${file.name}: ${file.type || "unknown type"} isn't a supported image.`,
		);
	}
	if (file.bytes.byteLength > MAX_UPLOAD_BYTES) {
		throw new GalleryError(`${file.name} is over ${MAX_UPLOAD_BYTES / 1024 / 1024} MiB.`);
	}
	const read = await readExif(file.bytes);
	const { width, height } = await measure(env, file.bytes, read);
	const id = uuid7();
	const key = `photos/${id}.${extension}`;
	const uploadedAt = options.uploadedAt ?? new Date().toISOString();
	const takenAt = read.exif?.takenAt ?? null;

	await env.BUCKET.put(key, file.bytes, {
		httpMetadata: { contentType: file.type },
		customMetadata: { name: file.name },
	});
	try {
		await db
			.insertInto("Gallery_Photo")
			.values({
				Id: id,
				Key: key,
				Source: options.source ?? null,
				ContentType: file.type,
				Size: file.bytes.byteLength,
				Width: width,
				Height: height,
				Alt: input.alt?.trim() || humanize(file.name),
				Title: input.title?.trim() || null,
				Description: input.description?.trim() || null,
				TakenAt: takenAt,
				UploadedAt: uploadedAt,
				SortAt: takenAt ?? uploadedAt,
				Exif: read.exif ? JSON.stringify(read.exif) : null,
				Published: input.published === false ? 0 : 1,
			})
			.execute();
		await setRelations(env, db, id, input);
	} catch (error) {
		// Don't leave an orphaned file behind a failed insert.
		await db
			.deleteFrom("Gallery_Photo")
			.where("Id", "=", id)
			.execute()
			.catch(() => {});
		await env.BUCKET.delete(key);
		throw error;
	}
	return requirePhoto(db, id);
}

export async function updatePhoto(
	env: CloudflareBindings,
	db: GalleryDb,
	id: string,
	input: PhotoInput,
): Promise<Photo> {
	const values = {
		...(input.alt === undefined ? {} : { Alt: input.alt.trim() }),
		...(input.title === undefined ? {} : { Title: input.title?.trim() || null }),
		...(input.description === undefined
			? {}
			: { Description: input.description?.trim() || null }),
		...(input.published === undefined ? {} : { Published: input.published ? 1 : 0 }),
	};
	if (values.Alt === "") {
		throw new GalleryError("Alt text can't be empty.");
	}
	if (Object.keys(values).length > 0) {
		const result = await db
			.updateTable("Gallery_Photo")
			.set(values)
			.where("Id", "=", id)
			.executeTakeFirst();
		if (Number(result.numUpdatedRows) === 0) {
			throw new GalleryError("Photo not found.");
		}
	}
	await setRelations(env, db, id, input);
	return requirePhoto(db, id);
}

export async function deletePhoto(
	env: CloudflareBindings,
	db: GalleryDb,
	id: string,
): Promise<void> {
	const row = await db
		.selectFrom("Gallery_Photo")
		.select("Key")
		.where("Id", "=", id)
		.executeTakeFirst();
	if (!row) {
		return;
	}
	// Album and label links cascade; a cover pointing here falls back to the newest photo.
	await db.deleteFrom("Gallery_Photo").where("Id", "=", id).execute();
	await env.BUCKET.delete(row.Key);
	await pruneLabels(db);
}

/** Replaces a photo's albums and/or labels, whichever the input includes, in one batch. */
async function setRelations(
	env: CloudflareBindings,
	db: GalleryDb,
	id: string,
	input: PhotoInput,
) {
	const queries = [];
	if (input.albums) {
		const slugs = [...new Set(input.albums)];
		const albums =
			slugs.length === 0
				? []
				: await db
						.selectFrom("Gallery_Album")
						.select(["Id", "Slug"])
						.where("Slug", "in", slugs)
						.execute();
		const missing = slugs.filter((slug) => !albums.some((album) => album.Slug === slug));
		if (missing.length > 0) {
			throw new GalleryError(`Unknown album: ${missing.join(", ")}.`);
		}
		queries.push(db.deleteFrom("Gallery_PhotoAlbum").where("PhotoId", "=", id));
		if (albums.length > 0) {
			queries.push(
				db
					.insertInto("Gallery_PhotoAlbum")
					.values(albums.map((album) => ({ PhotoId: id, AlbumId: album.Id }))),
			);
		}
	}
	if (input.labels) {
		const named = new Map<string, string>();
		for (const name of input.labels) {
			const slug = slugify(name);
			if (slug && !named.has(slug)) {
				named.set(slug, name.trim());
			}
		}
		if (named.size > 0) {
			await db
				.insertInto("Gallery_Label")
				.values(
					[...named].map(([slug, name]) => ({ Id: uuid7(), Slug: slug, Name: name })),
				)
				.onConflict((conflict) => conflict.column("Slug").doNothing())
				.execute();
		}
		const labels =
			named.size === 0
				? []
				: await db
						.selectFrom("Gallery_Label")
						.select("Id")
						.where("Slug", "in", [...named.keys()])
						.execute();
		queries.push(db.deleteFrom("Gallery_PhotoLabel").where("PhotoId", "=", id));
		if (labels.length > 0) {
			queries.push(
				db
					.insertInto("Gallery_PhotoLabel")
					.values(labels.map((label) => ({ PhotoId: id, LabelId: label.Id }))),
			);
		}
	}
	await batch(env, queries);
	if (input.labels) {
		await pruneLabels(db);
	}
}

/** Labels exist only while a photo uses them. */
async function pruneLabels(db: GalleryDb) {
	await db
		.deleteFrom("Gallery_Label")
		.where((eb) =>
			eb.not(
				eb.exists(
					eb
						.selectFrom("Gallery_PhotoLabel")
						.whereRef("Gallery_PhotoLabel.LabelId", "=", "Gallery_Label.Id")
						.select("PhotoId"),
				),
			),
		)
		.execute();
}

async function requirePhoto(db: GalleryDb, id: string): Promise<Photo> {
	const photo = await getPhoto(db, id, { includeUnpublished: true });
	if (!photo) {
		throw new GalleryError("Photo not found.");
	}
	return photo;
}

/** Creates an album, or updates the one with this slug. */
export async function saveAlbum(db: GalleryDb, input: AlbumInput): Promise<void> {
	const slug = slugify(input.slug || input.title);
	const title = input.title.trim();
	if (!slug || !title) {
		throw new GalleryError("An album needs a title.");
	}
	const values = {
		Title: title,
		Description: input.description?.trim() || null,
		CoverPhotoId: input.coverPhotoId || null,
		Position: input.position ?? 0,
	};
	await db
		.insertInto("Gallery_Album")
		.values({ Id: uuid7(), Slug: slug, ...values })
		.onConflict((conflict) => conflict.column("Slug").doUpdateSet(values))
		.execute();
}

/** Deletes the album; its photos stay in the gallery. */
export async function deleteAlbum(db: GalleryDb, slug: string): Promise<void> {
	await db.deleteFrom("Gallery_Album").where("Slug", "=", slug).execute();
}
