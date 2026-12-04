import type { Kysely } from "kysely";
import type { Migration, MigrationProvider } from "kysely/migration";
import { log } from "./log";
import { migrationLoaders } from "./migrations";

type MigrationModule = {
	default: Migration;
};

export type MigrationDatabase = {
	migrations: {
		name: string;
		timestamp: string;
	};
};

const migrationProvider: MigrationProvider = {
	async getMigrations() {
		const migrations = await Promise.all(
			Object.entries(migrationLoaders).map(async ([migrationName, loadMigration]) => {
				const module = (await loadMigration()) as MigrationModule;
				return [migrationName, module.default] as const;
			}),
		);

		return Object.fromEntries(migrations);
	},
};

export async function RunMigrations(db: Kysely<MigrationDatabase>): Promise<void> {
	try {
		const migrations = await migrationProvider.getMigrations();

		await db.schema
			.createTable("migrations")
			.ifNotExists()
			.addColumn("name", "varchar(255)", (column) => column.primaryKey().notNull())
			.addColumn("timestamp", "varchar(255)", (column) => column.notNull())
			.execute();

		const completedMigrations = await db
			.selectFrom("migrations")
			.select("name")
			.execute();

		const completedMigrationNames = new Set(completedMigrations.map(({ name }) => name));
		const pendingMigrations = Object.entries(migrations)
			.filter(([migrationName]) => !completedMigrationNames.has(migrationName))
			.toSorted(([left], [right]) => left.localeCompare(right));

		await pendingMigrations.reduce(
			async (previousMigration, [migrationName, migration]) => {
				await previousMigration;
				await migration.up(db);
				await db
					.insertInto("migrations")
					.values({ name: migrationName, timestamp: new Date().toISOString() })
					.execute();

				log.info("Migration applied", { migration: migrationName });
			},
			Promise.resolve(),
		);
	} catch (error) {
		log.error("Couldn't set up the database schema", { error });
		throw error;
	}
}

export async function RollbackMigration(
	db: Kysely<MigrationDatabase>,
	n: number | undefined = 1,
): Promise<void> {
	try {
		const migrations = await migrationProvider.getMigrations();

		// D1 has no interactive transactions, so each step runs on its own: a migration's
		// record is deleted only after its `down` succeeds, and a failure stops the loop.
		const completedMigrations = await db
			.selectFrom("migrations")
			.select("name")
			.orderBy("timestamp", "desc")
			.orderBy("name", "desc")
			.limit(n ?? 1)
			.execute();

		if (completedMigrations.length === 0) {
			log.info("No migrations to roll back");
			return;
		}

		for (const { name } of completedMigrations) {
			const migration = migrations[name];
			if (!migration?.down) {
				throw new Error(`Migration ${name} does not have a down function`);
			}

			// oxlint-disable-next-line no-await-in-loop -- Migrations must roll back in order.
			await migration.down(db);
			// oxlint-disable-next-line no-await-in-loop -- Delete the record only after rollback completes.
			await db.deleteFrom("migrations").where("name", "=", name).execute();

			log.info("Migration rolled back", { migration: name });
		}

		log.info("Rollback finished", { count: n ?? 1 });
	} catch (error) {
		log.error("Rollback failed", { error });
		throw error;
	}
}
