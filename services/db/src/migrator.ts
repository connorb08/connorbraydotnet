import type { MigrationDatabase } from "./migrate";
import { log } from "./log";
import { RollbackMigration, RunMigrations } from "./migrate";
import { migrationLoaders } from "./migrations";
import { DurableObject } from "cloudflare:workers";
import { Kysely } from "kysely";
import { D1Dialect } from "kysely-d1";

/** Every migration in this deploy, oldest first. */
export const MIGRATIONS = Object.keys(migrationLoaders).toSorted();

/** The newest migration in this deploy; the Migrator compares it with what it last applied. */
export const LATEST_MIGRATION = MIGRATIONS.at(-1) ?? "";

export type MigrationState =
	/** Already up to date: nothing ran. */
	| "current"
	/** Pending migrations were applied by this call. */
	| "migrated"
	/** Paused after a rollback; `migrate()` resumes. */
	| "paused";

export interface MigrationStatus {
	state: MigrationState;
	/** The newest migration known to be applied. */
	applied: string | null;
	latest: string;
}

/**
 * Runs D1 migrations once per deploy, for every worker that shares the database.
 *
 * There's one instance (see `migratorFor`), so it's a lock across isolates and colos.
 * `ensure()` blocks other calls while it works, so concurrent first requests after a deploy
 * wait for one run instead of racing. It remembers the newest migration it applied, so later
 * calls return without touching D1. The `migrations` table in D1 stays the record of what
 * has run; this only decides when to look.
 *
 * A rollback pauses it, or the next request would re-apply what was just rolled back.
 */
export class Migrator extends DurableObject<Env> {
	private database() {
		return new Kysely<MigrationDatabase>({
			dialect: new D1Dialect({ database: this.env.DB }),
		});
	}

	private async status(state: MigrationState): Promise<MigrationStatus> {
		return {
			state,
			applied: (await this.ctx.storage.get<string>("applied")) ?? null,
			latest: LATEST_MIGRATION,
		};
	}

	/** Whether automatic migration is paused (after a rollback). Reads only. */
	async paused(): Promise<boolean> {
		return (await this.ctx.storage.get<boolean>("paused")) ?? false;
	}

	/** Applies pending migrations unless they're already applied or migrations are paused. */
	async ensure(): Promise<MigrationStatus> {
		if (await this.ctx.storage.get<boolean>("paused")) {
			return this.status("paused");
		}
		if ((await this.ctx.storage.get<string>("applied")) === LATEST_MIGRATION) {
			return this.status("current");
		}
		return this.ctx.blockConcurrencyWhile(async () => {
			// Another call may have finished the run while this one waited.
			if ((await this.ctx.storage.get<string>("applied")) === LATEST_MIGRATION) {
				return this.status("current");
			}
			await RunMigrations(this.database());
			await this.ctx.storage.put("applied", LATEST_MIGRATION);
			log.info("Migrations up to date", { latest: LATEST_MIGRATION });
			return this.status("migrated");
		});
	}

	/** Resumes after a rollback and applies anything pending. */
	async migrate(): Promise<MigrationStatus> {
		await this.ctx.storage.delete("paused");
		await this.ctx.storage.delete("applied");
		return this.ensure();
	}

	/** Rolls back the last `n` migrations and pauses automatic migration until `migrate()`. */
	async rollback(n = 1): Promise<MigrationStatus> {
		return this.ctx.blockConcurrencyWhile(async () => {
			await this.ctx.storage.put("paused", true);
			await this.ctx.storage.delete("applied");
			await RollbackMigration(this.database(), n);
			return this.status("paused");
		});
	}
}

/** The single Migrator for this worker's database. */
export function migratorFor(env: Env): DurableObjectStub<Migrator> {
	return env.MIGRATOR.get(env.MIGRATOR.idFromName("d1"));
}

export interface MigrationOverview {
	/** Every migration this deploy knows, oldest first, with when it was applied (or null). */
	migrations: { name: string; appliedAt: string | null }[];
	latest: string;
	/** Automatic migration is paused after a rollback until migrations are run again. */
	paused: boolean;
}
