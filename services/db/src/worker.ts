import type { RPCResult } from "../../../packages/types/src";
import type { MigrationDatabase } from "./migrate";
import type { MigrationOverview, MigrationStatus } from "./migrator";
import type { Database } from "./schema";
import { log } from "./log";
import { LATEST_MIGRATION, MIGRATIONS, migratorFor } from "./migrator";
import { WorkerEntrypoint } from "cloudflare:workers";
import { Kysely, ParseJSONResultsPlugin } from "kysely";
import { D1Dialect } from "kysely-d1";

export { Migrator } from "./migrator";

/**
 * Whether this isolate has confirmed migrations are applied, so later calls skip the
 * Migrator. A flag, not a shared promise: a promise belongs to the request that created it.
 */
let migrated = false;

async function ensureMigrated(env: Env): Promise<MigrationStatus | undefined> {
	if (migrated) {
		return undefined;
	}
	const status = await migratorFor(env).ensure();
	// While paused (after a rollback) keep asking, so resuming takes effect here too.
	migrated = status.state !== "paused";
	return status;
}

export class Entrypoint extends WorkerEntrypoint<Env> {
	public override async fetch() {
		return new Response(JSON.stringify({}));
	}

	public async GetQueens() {
		await ensureMigrated(this.env);
		const db = new Kysely<Database>({
			dialect: new D1Dialect({ database: this.env.DB }),
			plugins: [new ParseJSONResultsPlugin()],
		});
		const data = await db
			.selectFrom("Queens_Game")
			.innerJoin("Queens_Definition", "Queens_Game.Id", "Queens_Definition.GameId")
			.innerJoin("Queens_Solution", "Queens_Game.Id", "Queens_Solution.GameId")
			.orderBy("Queens_Game.Id", "desc")
			.limit(1)
			.selectAll()
			.executeTakeFirst();
		log.debug("Fetched queens from D1", { data });
		return data;
	}

	/**
	 * Applies pending migrations if this deploy added any. Every worker that uses the shared
	 * database calls this before its first query (once per isolate); it's a no-op once the
	 * database is current. See `Migrator`.
	 */
	public async EnsureMigrations(): Promise<RPCResult<MigrationStatus>> {
		try {
			const status = await ensureMigrated(this.env);
			return {
				data: status ?? {
					state: "current",
					applied: LATEST_MIGRATION,
					latest: LATEST_MIGRATION,
				},
			};
		} catch (error) {
			log.error("Automatic migration failed", { error });
			return { error: "Automatic migration failed" };
		}
	}

	/** Which migrations are applied and whether automatic migration is paused. Changes nothing. */
	public async GetMigrationStatus(): Promise<RPCResult<MigrationOverview>> {
		try {
			const db = new Kysely<MigrationDatabase>({
				dialect: new D1Dialect({ database: this.env.DB }),
			});
			const [rows, paused] = await Promise.all([
				db
					.selectFrom("migrations")
					.select(["name", "timestamp"])
					.execute()
					// Before the first run there's no migrations table: nothing is applied.
					.catch(() => []),
				migratorFor(this.env).paused(),
			]);
			const applied = new Map(rows.map((row) => [row.name, row.timestamp]));
			const names = [...new Set([...MIGRATIONS, ...applied.keys()])].toSorted();
			return {
				data: {
					migrations: names.map((name) => ({
						name,
						appliedAt: applied.get(name) ?? null,
					})),
					latest: LATEST_MIGRATION,
					paused,
				},
			};
		} catch (error) {
			log.error("Couldn't read migration status", { error });
			return { error: "Couldn't read migration status" };
		}
	}

	/** Applies pending migrations now, resuming automatic migration after a rollback. */
	public async RunMigrations(): Promise<RPCResult<string>> {
		try {
			const status = await migratorFor(this.env).migrate();
			migrated = true;
			return {
				data:
					status.state === "migrated"
						? `Migrated to ${status.latest}.`
						: `Already up to date (${status.latest}).`,
			};
		} catch (error) {
			log.error("Migrations failed", { error });
			return { error: "Error running migrations" };
		}
	}

	/** Rolls back the last `n` migrations and pauses automatic migration until RunMigrations. */
	public async RollbackMigration(n?: number): Promise<RPCResult<string>> {
		try {
			await migratorFor(this.env).rollback(n);
			migrated = false;
			return {
				data: "Migration rolled back. Automatic migration is paused until migrations are run again.",
			};
		} catch (error) {
			log.error("Rollback failed", { error });
			return { error: "Error rolling back migration" };
		}
	}
}

// biome-ignore lint/complexity/noRedundantDefaultExport: cuz
export default Entrypoint;
