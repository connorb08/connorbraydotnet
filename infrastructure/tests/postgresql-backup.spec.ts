import type { PostgresqlBackup } from "../cluster/resources/database/backup";
import { requireRecord } from "../shared/src/transforms";
import { ComponentResource, Config, isSecret, runtime } from "@pulumi/pulumi";
import { beforeAll, describe, expect, test } from "bun:test";
import { Buffer } from "node:buffer";

const resources: { type: string; name: string; inputs: Record<string, unknown> }[] = [];
const baseConfig: Record<string, string> = {
	"cluster:postgresqlBackupHost": "zh1234.rsync.net",
	"cluster:postgresqlBackupUser": "zh1234",
	"cluster:postgresqlBackupKnownHosts":
		"# zh1234.rsync.net:22 SSH-2.0-OpenSSH_10.6\nzh1234.rsync.net ssh-ed25519 AAAAC3NzaTestKey",
	"cluster:postgresqlBackupEncryptionPassword": "test-encryption-password",
	"cluster:postgresqlBackupEncryptionSalt": "test-encryption-salt-value",
	"cluster:postgresqlBackupServerName": "postgresql-v2",
	"cluster:postgresqlRecoverySource": "postgresql",
	"cluster:postgresqlRecoveryTargetTime": "2026-11-30T12:00:00Z",
};
const secretKeys = [
	"cluster:postgresqlBackupEncryptionPassword",
	"cluster:postgresqlBackupEncryptionSalt",
];

let backupModule: typeof import("../cluster/resources/database/backup");
let backup: PostgresqlBackup;

function find(type: string, name: string) {
	const found = resources.find((entry) => entry.type === type && entry.name === name);
	if (!found) {
		throw new Error(`Missing resource: ${name} (${type})`);
	}
	return found.inputs;
}

beforeAll(async () => {
	await runtime.setMocks(
		{
			newResource: (args) => {
				const inputs = requireRecord(args.inputs, "Mock inputs must be a mapping.");
				resources.push({ type: args.type, name: args.name, inputs });
				const state: Record<string, unknown> = { ...inputs };
				if (args.type === "tls:index/privateKey:PrivateKey") {
					state.publicKeyOpenssh = "ssh-ed25519 test-public-key\n";
					state.privateKeyOpenssh = "test-private-key";
				}
				if (args.type === "random:index/randomPassword:RandomPassword") {
					state.result = `test-${args.name}`;
				}
				return { id: args.name, state };
			},
			call: (args) => args.inputs,
		},
		"cluster",
		"test",
		false,
	);
	runtime.setAllConfig(baseConfig, secretKeys);
	backupModule = await import("../cluster/resources/database/backup");
	await runtime.runInPulumiStack(async () => {
		const settings = backupModule.readBackupSettings(new Config());
		if (!settings) {
			throw new Error("Backup settings should be configured.");
		}
		const dependency = new ComponentResource("test:Dependency", "dependency");
		backup = new backupModule.PostgresqlBackup(
			settings,
			"postgresql",
			dependency,
			dependency,
		);
		backup.scheduledBackup("postgresql", dependency);
		return {};
	});
	await runtime.disconnect();
});

describe("PostgreSQL backups", () => {
	test("acknowledges S3 writes only after they reach rsync.net", () => {
		const deployment = requireRecord(
			find("kubernetes:apps/v1:Deployment", "postgresql-backup-gateway").spec,
			"spec",
		);
		// Serialized check first: Bun's toMatchObject can rewrite matched values in place.
		const serialized = JSON.stringify(deployment);
		expect(serialized).toContain('"args":["serve","s3","backup:"');
		expect(serialized).toContain('"--vfs-cache-mode","off"');
		expect(deployment).toMatchObject({ replicas: 1, strategy: { type: "Recreate" } });
	});

	test("pins the rsync.net host key and encrypts client-side", () => {
		// Secret inputs arrive wrapped in Pulumi's secret envelope.
		const envelope = requireRecord(
			find("kubernetes:core/v1:Secret", "postgresql-backup-rclone").stringData,
			"stringData",
		);
		const data = requireRecord(envelope.value ?? envelope, "stringData value");
		expect(data.known_hosts).toBe("zh1234.rsync.net ssh-ed25519 AAAAC3NzaTestKey\n");
		expect(data.SFTP_HOST_KEY_ALGORITHMS).toBe("ssh-ed25519");
		expect(data.CRYPT_PASSWORD).toBe("test-encryption-password");
	});

	test("points the ObjectStore at the gateway", () => {
		const spec = requireRecord(
			find("kubernetes:barmancloud.cnpg.io/v1:ObjectStore", "postgresql-backups").spec,
			"spec",
		);
		expect(spec).toMatchObject({
			retentionPolicy: "30d",
			configuration: {
				destinationPath: "s3://postgresql/",
				endpointURL: "http://postgresql-backup-gateway.postgresql.svc.cluster.local:9000",
				wal: { compression: "gzip" },
			},
		});
	});

	test("schedules daily plugin backups", () => {
		expect(
			find("kubernetes:postgresql.cnpg.io/v1:ScheduledBackup", "postgresql-daily-backup")
				.spec,
		).toMatchObject({
			schedule: "0 0 3 * * *",
			method: "plugin",
			pluginConfiguration: { name: "barman-cloud.cloudnative-pg.io" },
		});
	});

	test("restores from the source archive and archives under a new server name", () => {
		expect(backup.chartValues()).toEqual({
			plugins: [
				{
					name: "barman-cloud.cloudnative-pg.io",
					enabled: true,
					isWALArchiver: true,
					parameters: {
						barmanObjectName: "postgresql-backups",
						serverName: "postgresql-v2",
					},
				},
			],
			recovery: {
				method: "plugin",
				clusterName: "postgresql",
				pitrTarget: { time: "2026-11-30T12:00:00Z" },
				pluginConfiguration: {
					name: "barman-cloud.cloudnative-pg.io",
					parameters: { barmanObjectName: "postgresql-backups" },
				},
				objectStore: { create: false },
				secret: { create: false },
			},
		});
	});

	test("exposes the SSH public key as a secret-free output", async () => {
		const key = await new Promise((resolve) => backup.sshPublicKey.apply(resolve));
		expect(key).toBe("ssh-ed25519 test-public-key");
		expect(await isSecret(backup.sshPublicKey)).toBe(false);
	});

	test("refuses to restore into the archive it reads from", () => {
		runtime.setAllConfig(
			{ ...baseConfig, "cluster:postgresqlBackupServerName": "postgresql" },
			secretKeys,
		);
		expect(() => backupModule.readBackupSettings(new Config())).toThrow("must differ");
		runtime.setAllConfig(
			{ ...baseConfig, "cluster:postgresqlRecoveryTargetTime": "2026-11-30 12:00" },
			secretKeys,
		);
		expect(() => backupModule.readBackupSettings(new Config())).toThrow("RFC 3339");
		runtime.setAllConfig({}, []);
		expect(backupModule.readBackupSettings(new Config())).toBeUndefined();
	});
});

// Synthetic key bodies: only the header fields the validator reads, never a real key.
function opensshKey(cipher: string) {
	const magic = Buffer.from("openssh-key-v1\0");
	const length = Buffer.alloc(4);
	length.writeUInt32BE(cipher.length);
	const body = Buffer.concat([magic, length, Buffer.from(cipher)]).toString("base64");
	return `-----BEGIN OPENSSH PRIVATE KEY-----\n${body}\n-----END OPENSSH PRIVATE KEY-----`; // gitleaks:allow
}

describe("existing SSH key", () => {
	test("accepts an unencrypted OpenSSH key", () => {
		expect(backupModule.requireUnencryptedOpensshKey(opensshKey("none"))).toEndWith(
			"-----END OPENSSH PRIVATE KEY-----\n",
		);
	});

	test("rejects passphrase-protected and non-OpenSSH keys", () => {
		expect(() =>
			backupModule.requireUnencryptedOpensshKey(opensshKey("aes256-ctr")),
		).toThrow("must not have a passphrase");
		expect(() =>
			backupModule.requireUnencryptedOpensshKey(
				"-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----",
			),
		).toThrow("must be an OpenSSH private key");
	});
});

test("limits host key negotiation to the pinned key types", () => {
	expect(
		backupModule.hostKeyAlgorithms([
			"host ssh-ed25519 AAAA",
			"host ecdsa-sha2-nistp256 AAAA",
			"host ssh-rsa AAAA",
			"host ssh-ed25519 BBBB",
		]),
	).toBe("ssh-ed25519 ecdsa-sha2-nistp256 rsa-sha2-512 rsa-sha2-256");
});
