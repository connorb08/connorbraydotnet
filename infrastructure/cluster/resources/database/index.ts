import type { ClusterLocalStorage } from "../storage";
import type { PostgresqlApplicationConfig, PostgresqlConnection } from "./types";
import type { ComponentResourceOptions, Output, Resource } from "@pulumi/pulumi";
import { PostgresqlBackup, readBackupSettings } from "./backup";
import { PostgresqlCluster } from "./cluster";
import { PostgresqlOperator } from "./operator";
import { createDatabaseCredentials } from "./server";
import { ComponentResource, Config, log } from "@pulumi/pulumi";
import { createNamespace } from "inf-shared/utils";

export class PostgresqlDatabase extends ComponentResource {
	public readonly chart: ReturnType<typeof PostgresqlCluster>;
	public readonly host = "postgresql-rw.postgresql.svc.cluster.local.";
	public readonly port = 5432;
	public readonly backup: PostgresqlBackup | undefined;
	/** Add this to the rsync.net authorized_keys file. Undefined while backups are unconfigured. */
	public readonly backupSshPublicKey: Output<string> | undefined;
	private readonly connections = new Map<string, PostgresqlConnection>();

	constructor(
		storage: ClusterLocalStorage,
		applications: Record<string, PostgresqlApplicationConfig>,
		certManager: Resource,
		options?: ComponentResourceOptions,
	) {
		super(
			"connor-bray:infrastructure:cluster:resources:database:Postgresql",
			"postgresql",
			{},
			options,
		);
		const childOptions = { parent: this };
		const namespace = createNamespace("postgresql", {}, childOptions);
		const operator = PostgresqlOperator({ options: childOptions });
		const credentials = Object.entries(applications).map(([name, config]) => {
			if (
				!/^[a-z][a-z0-9]{0,47}$/.test(name) ||
				["postgres", "template0", "template1", "app"].includes(name) ||
				name.startsWith("pg_")
			) {
				throw new Error(
					`PostgreSQL: invalid or reserved application database name: ${name}`,
				);
			}
			return createDatabaseCredentials(
				name,
				namespace.metadata.name,
				config,
				childOptions,
			);
		});
		const backupSettings = readBackupSettings(new Config());
		if (backupSettings === undefined) {
			void log.warn(
				"PostgreSQL: backups are disabled. Set cluster:postgresqlBackupHost (see resources/database/BACKUP.md).",
				this,
			);
		} else {
			this.backup = new PostgresqlBackup(
				backupSettings,
				namespace.metadata.name,
				operator.chart,
				certManager,
				{ parent: this, dependsOn: [namespace] },
			);
			this.backupSshPublicKey = this.backup.sshPublicKey;
		}
		this.chart = PostgresqlCluster(
			namespace.metadata.name,
			storage,
			credentials,
			this.backup,
			{
				parent: this,
				dependsOn: [
					operator.chart,
					storage.chart,
					namespace,
					...credentials.map((entry) => entry.secret),
					...(this.backup?.dependencies ?? []),
				],
			},
		);
		this.backup?.scheduledBackup(namespace.metadata.name, this.chart);
		for (const { name, password } of credentials) {
			this.connections.set(name, {
				host: this.host,
				port: this.port,
				name,
				username: name,
				password,
				resource: this.chart,
			});
		}
		this.registerOutputs({
			host: this.host,
			port: this.port,
			databases: [...this.connections.keys()],
			backupServerName: this.backup?.serverName,
		});
	}

	public database(name: string): PostgresqlConnection {
		const connection = this.connections.get(name);
		if (!connection) {
			throw new Error(`PostgreSQL: database ${name} has not been provisioned.`);
		}
		return connection;
	}
}
