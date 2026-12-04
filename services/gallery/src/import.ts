import type { GalleryDb } from "./db";
import type { ImportResult } from "gallery-ui/types";
import { log } from "./log";
import { createPhoto, humanize, saveAlbum } from "./write";
import { slugify } from "gallery-ui/types";

/** content-manager kept gallery photos under this prefix; a subfolder was the category. */
const LEGACY_PREFIX = "gallery/";
const IMAGE_FILE = /\.(?:jpe?g|png|webp|avif|heic|tiff?)$/i;

async function listLegacy(bucket: R2Bucket): Promise<R2Object[]> {
	const objects: R2Object[] = [];
	let cursor: string | undefined;
	do {
		// oxlint-disable-next-line no-await-in-loop -- pages must be fetched in order.
		const page = await bucket.list({
			prefix: LEGACY_PREFIX,
			cursor,
			include: ["customMetadata", "httpMetadata"],
		});
		objects.push(...page.objects.filter((object) => IMAGE_FILE.test(object.key)));
		cursor = page.truncated ? page.cursor : undefined;
	} while (cursor);
	return objects;
}

/**
 * Copies photos from content-manager's bucket, a few per call to stay inside a request's
 * limits. Each keeps its upload time, title and alt text, and its folder becomes an album.
 * Already-imported photos are skipped, so it's safe to call until `remaining` is 0.
 */
export async function importLegacy(
	env: CloudflareBindings,
	db: GalleryDb,
	batchSize = 5,
): Promise<ImportResult> {
	const objects = await listLegacy(env.LEGACY_CONTENT);
	const imported = new Set<string>();
	// D1 allows 100 bound parameters per query.
	for (let index = 0; index < objects.length; index += 90) {
		const keys = objects.slice(index, index + 90).map((object) => object.key);
		// oxlint-disable-next-line no-await-in-loop -- chunks are small and few.
		const rows = await db
			.selectFrom("Gallery_Photo")
			.select("Source")
			.where("Source", "in", keys)
			.execute();
		for (const row of rows) {
			if (row.Source) {
				imported.add(row.Source);
			}
		}
	}
	const pending = objects.filter((object) => !imported.has(object.key));
	const result: ImportResult = {
		imported: 0,
		skipped: imported.size,
		failed: [],
		remaining: 0,
	};

	for (const object of pending.slice(0, batchSize)) {
		try {
			// oxlint-disable-next-line no-await-in-loop -- one photo at a time keeps memory low.
			await importOne(env, db, object);
			result.imported++;
		} catch (error) {
			log.error("Couldn't import photo", { key: object.key, error });
			result.failed.push(object.key);
		}
	}
	result.remaining = pending.length - result.imported - result.failed.length;
	return result;
}

async function importOne(env: CloudflareBindings, db: GalleryDb, object: R2Object) {
	const body = await env.LEGACY_CONTENT.get(object.key);
	if (!body) {
		throw new Error("Object disappeared.");
	}
	const meta = object.customMetadata ?? {};
	const path = object.key.slice(LEGACY_PREFIX.length).split("/");
	const file = path.pop() ?? object.key;
	const folder = path.at(-1);
	const category = meta.category ?? (folder ? humanize(folder) : undefined);
	const albums: string[] = [];
	if (category) {
		const slug = slugify(category);
		const exists = await db
			.selectFrom("Gallery_Album")
			.select("Id")
			.where("Slug", "=", slug)
			.executeTakeFirst();
		if (!exists) {
			await saveAlbum(db, { slug, title: category });
		}
		albums.push(slug);
	}
	const stored = meta.uploaded;
	await createPhoto(
		env,
		db,
		{
			name: file,
			type:
				object.httpMetadata?.contentType ??
				body.httpMetadata?.contentType ??
				"image/jpeg",
			bytes: await body.arrayBuffer(),
		},
		{ title: meta.title, alt: meta.alt, albums },
		{
			source: object.key,
			uploadedAt:
				stored && !Number.isNaN(Date.parse(stored))
					? stored
					: object.uploaded.toISOString(),
		},
	);
}
