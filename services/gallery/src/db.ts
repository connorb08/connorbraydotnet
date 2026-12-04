import type { Database } from "db/schema";
import type { Compilable } from "kysely";
import { log } from "./log";
import { Kysely } from "kysely";
import { D1Dialect } from "kysely-d1";

export type GalleryDb = Kysely<Database>;

export function database(env: CloudflareBindings): GalleryDb {
	return new Kysely<Database>({ dialect: new D1Dialect({ database: env.DB }) });
}

/**
 * Whether this isolate has confirmed migrations are applied. A flag, not a shared promise:
 * a promise belongs to the request that created it, and other requests can't await it.
 */
let migrated = false;

/**
 * The database, once the db worker has applied any migrations this deploy added (the gallery
 * tables are among them). Costs one RPC per isolate; after that it returns straight away.
 * Concurrent first requests may each ask; the db worker's Migrator runs them one at a time.
 */
export async function ready(env: CloudflareBindings): Promise<GalleryDb> {
	if (!migrated) {
		const result = await env.MIGRATIONS.EnsureMigrations();
		if (result.error !== undefined) {
			log.error("Couldn't apply database migrations", { error: result.error });
			throw new Error(result.error);
		}
		migrated = true;
	}
	return database(env);
}

/** Runs the queries as one D1 batch: all of them apply, or none do. */
export async function batch(
	env: CloudflareBindings,
	queries: Compilable[],
): Promise<void> {
	if (queries.length === 0) {
		return;
	}
	await env.DB.batch(
		queries.map((query) => {
			const compiled = query.compile();
			return env.DB.prepare(compiled.sql).bind(...compiled.parameters);
		}),
	);
}
