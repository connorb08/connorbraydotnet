import type {
	ComponentResourceOptions,
	Config,
	Input,
	Output,
	Resource,
} from "@pulumi/pulumi";
import { apiextensions, apps, core, helm } from "@pulumi/kubernetes";
import { all, ComponentResource, interpolate, secret, unsecret } from "@pulumi/pulumi";
import { RandomPassword } from "@pulumi/random";
import { getPublicKeyOutput, PrivateKey } from "@pulumi/tls";
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";

const pluginName = "barman-cloud.cloudnative-pg.io";
const gatewayName = "postgresql-backup-gateway";
const gatewayPort = 9000;
const bucket = "postgresql";
const rcloneImage = "docker.io/rclone/rclone:1.76.0";

export const backupObjectStoreName = "postgresql-backups";

export interface PostgresqlBackupSettings {
	/** rsync.net host, e.g. zh1234.rsync.net. */
	host: string;
	user: string;
	/** Output of `ssh-keyscan -t ed25519 <host>`; pins the server host key. */
	knownHosts: string;
	/** Host key algorithms matching the pinned keys, so the server can't offer an unpinned type. */
	hostKeyAlgorithms: string;
	/** Directory relative to the rsync.net home directory (no leading slash). */
	path: string;
	/** rclone crypt password and salt. Losing these makes every backup unreadable. */
	encryptionPassword: Output<string>;
	encryptionSalt: Output<string>;
	/** Dedicated, unencrypted OpenSSH private key. Generated in Pulumi when unset. */
	sshPrivateKey?: Output<string>;
	/** Barman server name this cluster archives into. Must change after every recovery. */
	serverName: string;
	retentionPolicy: string;
	schedule: string;
	recovery?: PostgresqlRecoverySettings;
}

export interface PostgresqlRecoverySettings {
	/** Server name of the archive to restore from. */
	sourceServerName: string;
	/** Optional PITR target, RFC 3339 with an explicit offset. */
	targetTime?: string;
}

const namePattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const timestampPattern =
	/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function fail(message: string): never {
	throw new Error(`PostgreSQL backup: ${message}`);
}

/** rclone cannot use passphrase-protected OpenSSH keys, so reject them before deploying. */
export function requireUnencryptedOpensshKey(value: string): string {
	const key = `${value.trim()}\n`;
	const match =
		/^-----BEGIN OPENSSH PRIVATE KEY-----\n([\s\S]+?)\n-----END OPENSSH PRIVATE KEY-----\n$/.exec(
			key,
		);
	if (!match?.[1]) {
		fail(
			"postgresqlBackupSshPrivateKey must be an OpenSSH private key (ssh-keygen default format).",
		);
	}
	const body = Buffer.from(match[1].replace(/\s/g, ""), "base64");
	const magic = "openssh-key-v1\0";
	const cipherLength =
		body.length >= magic.length + 4 ? body.readUInt32BE(magic.length) : 0;
	const cipher = body
		.subarray(magic.length + 4, magic.length + 4 + cipherLength)
		.toString();
	if (body.subarray(0, magic.length).toString() !== magic || cipher !== "none") {
		fail(
			"postgresqlBackupSshPrivateKey must not have a passphrase (rclone cannot read encrypted OpenSSH keys). " +
				"Use a dedicated key created with: ssh-keygen -t ed25519 -N ''",
		);
	}
	return key;
}

/**
 * Without an explicit list, the server may present a key type that isn't pinned and Go's
 * knownhosts check fails with "key mismatch". Legacy ssh-rsa (SHA-1) is mapped to rsa-sha2.
 */
export function hostKeyAlgorithms(knownHostLines: string[]): string {
	const algorithms = new Set<string>();
	for (const line of knownHostLines) {
		const type = line.split(/\s+/)[1] ?? "";
		if (type === "ssh-rsa") {
			algorithms.add("rsa-sha2-512").add("rsa-sha2-256");
		} else {
			algorithms.add(type);
		}
	}
	return [...algorithms].join(" ");
}

function fromSecret(name: string, key: string) {
	return { name: key, valueFrom: { secretKeyRef: { name, key } } };
}

/** Reads backup settings; returns undefined when backups are not configured yet. */
export function readBackupSettings(config: Config): PostgresqlBackupSettings | undefined {
	const host = config.get("postgresqlBackupHost");
	if (host === undefined) {
		return undefined;
	}
	if (!/^[a-z0-9.-]+$/.test(host)) {
		fail("postgresqlBackupHost must be a hostname.");
	}
	const user = config.require("postgresqlBackupUser");
	if (!/^[a-zA-Z0-9_-]+$/.test(user)) {
		fail("postgresqlBackupUser must be a plain account name.");
	}
	const knownHosts = config.require("postgresqlBackupKnownHosts").trim();
	// Drop blank lines and ssh-keyscan's "# host:22 SSH-2.0-..." banner comments.
	const knownHostLines = knownHosts
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line !== "" && !line.startsWith("#"));
	if (
		knownHostLines.length === 0 ||
		knownHostLines.some((line) => line.split(/\s+/).length < 3)
	) {
		fail("postgresqlBackupKnownHosts must be known_hosts lines (ssh-keyscan output).");
	}
	const path = config.get("postgresqlBackupPath") ?? "cnpg";
	if (!/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(path)) {
		fail("postgresqlBackupPath must be a relative path without a leading slash.");
	}
	const serverName = config.get("postgresqlBackupServerName") ?? "postgresql";
	if (!namePattern.test(serverName)) {
		fail("postgresqlBackupServerName must be a DNS label.");
	}
	const retentionPolicy = config.get("postgresqlBackupRetention") ?? "30d";
	if (!/^[1-9]\d*[dwm]$/.test(retentionPolicy)) {
		fail("postgresqlBackupRetention must look like 30d, 4w or 3m.");
	}
	const schedule = config.get("postgresqlBackupSchedule") ?? "0 0 3 * * *";
	if (schedule.trim().split(/\s+/).length !== 6) {
		fail("postgresqlBackupSchedule must be a six-field cron expression (with seconds).");
	}
	const requirePassphrase = (key: string) =>
		config.requireSecret(key).apply((value) => {
			if (value.length < 16 || /\s/.test(value)) {
				fail(`${key} must be at least 16 characters with no whitespace.`);
			}
			return value;
		});

	let recovery: PostgresqlRecoverySettings | undefined;
	const sourceServerName = config.get("postgresqlRecoverySource");
	if (sourceServerName !== undefined) {
		if (!namePattern.test(sourceServerName)) {
			fail("postgresqlRecoverySource must be a DNS label.");
		}
		if (sourceServerName === serverName) {
			fail(
				"postgresqlBackupServerName must differ from postgresqlRecoverySource, " +
					"otherwise the restored cluster would overwrite the archive it came from.",
			);
		}
		const targetTime = config.get("postgresqlRecoveryTargetTime");
		if (targetTime !== undefined && !timestampPattern.test(targetTime)) {
			fail(
				"postgresqlRecoveryTargetTime must be RFC 3339 with an offset, e.g. 2026-11-30T12:00:00Z.",
			);
		}
		recovery = { sourceServerName, targetTime };
	}

	return {
		host,
		user,
		knownHosts: `${knownHostLines.join("\n")}\n`,
		hostKeyAlgorithms: hostKeyAlgorithms(knownHostLines),
		path,
		encryptionPassword: requirePassphrase("postgresqlBackupEncryptionPassword"),
		encryptionSalt: requirePassphrase("postgresqlBackupEncryptionSalt"),
		sshPrivateKey: config
			.getSecret("postgresqlBackupSshPrivateKey")
			?.apply(requireUnencryptedOpensshKey),
		serverName,
		retentionPolicy,
		schedule,
		recovery,
	};
}

/**
 * Continuous WAL archiving and base backups to rsync.net.
 *
 * CNPG (barman-cloud plugin) -> in-cluster `rclone serve s3` -> rclone crypt -> SFTP to rsync.net.
 * The gateway runs with `--vfs-cache-mode off`, so an S3 PUT only succeeds once the
 * object has reached rsync.net. A write-back cache would acknowledge WAL that only lives in
 * the pod, and PostgreSQL would recycle it.
 */
export class PostgresqlBackup extends ComponentResource {
	public readonly sshPublicKey: Output<string>;
	public readonly serverName: string;
	/** Resources the CNPG Cluster must wait for. */
	public readonly dependencies: Resource[];
	private readonly settings: PostgresqlBackupSettings;

	constructor(
		settings: PostgresqlBackupSettings,
		namespace: Input<string>,
		operator: Resource,
		certManager: Resource,
		options?: ComponentResourceOptions,
	) {
		super(
			"connor-bray:infrastructure:cluster:resources:database:postgresql:Backup",
			"postgresql-backup",
			{},
			options,
		);
		const childOptions = { parent: this };
		this.settings = settings;
		this.serverName = settings.serverName;

		const plugin = new helm.v4.Chart(
			"barman-cloud",
			{
				name: "barman-cloud",
				// Must share the operator's namespace so CNPG discovers the plugin service.
				namespace: "cnpg-system",
				chart: "plugin-barman-cloud",
				version: "0.9.0",
				repositoryOpts: { repo: "https://cloudnative-pg.github.io/charts" },
				values: {
					resources: {
						requests: { cpu: "10m", memory: "32Mi" },
						limits: { memory: "128Mi" },
					},
				},
			},
			{ ...childOptions, dependsOn: [operator, certManager] },
		);

		let sshPrivateKey: Output<string>;
		if (settings.sshPrivateKey === undefined) {
			const generated = new PrivateKey(
				"postgresql-backup-ssh",
				{ algorithm: "ED25519" },
				childOptions,
			);
			sshPrivateKey = generated.privateKeyOpenssh;
			this.sshPublicKey = generated.publicKeyOpenssh.apply((key) => key.trim());
		} else {
			sshPrivateKey = settings.sshPrivateKey;
			// Exported so you can compare it with the line in rsync.net's authorized_keys.
			this.sshPublicKey = getPublicKeyOutput(
				{ privateKeyOpenssh: sshPrivateKey },
				childOptions,
			).publicKeyOpenssh.apply((key) => key.trim());
		}

		const accessKeyId = new RandomPassword(
			"postgresql-backup-access-key",
			{ length: 20, special: false, lower: false },
			childOptions,
		).result;
		const secretAccessKey = new RandomPassword(
			"postgresql-backup-secret-key",
			{ length: 40, special: false },
			childOptions,
		).result;

		// Shared by the gateway (auth) and the ObjectStore (client credentials).
		const s3Credentials = new core.v1.Secret(
			"postgresql-backup-s3",
			{
				metadata: { name: "postgresql-backup-s3", namespace },
				type: "Opaque",
				stringData: {
					ACCESS_KEY_ID: accessKeyId,
					ACCESS_SECRET_KEY: secretAccessKey,
					RCLONE_AUTH_KEY: secret(interpolate`"${accessKeyId},${secretAccessKey}"`),
				},
			},
			{ ...childOptions, additionalSecretOutputs: ["data", "stringData"] },
		);

		const rcloneSecretData = {
			id_ed25519: sshPrivateKey,
			known_hosts: settings.knownHosts,
			SFTP_HOST: settings.host,
			SFTP_USER: settings.user,
			SFTP_PATH: settings.path,
			SFTP_HOST_KEY_ALGORITHMS: settings.hostKeyAlgorithms,
			CRYPT_PASSWORD: settings.encryptionPassword,
			CRYPT_SALT: settings.encryptionSalt,
		};
		const rcloneSecret = new core.v1.Secret(
			"postgresql-backup-rclone",
			{
				metadata: { name: "postgresql-backup-rclone", namespace },
				type: "Opaque",
				stringData: rcloneSecretData,
			},
			{ ...childOptions, additionalSecretOutputs: ["data", "stringData"] },
		);
		const checksum = unsecret(
			all([rcloneSecretData, accessKeyId, secretAccessKey]).apply((values) =>
				createHash("sha256").update(JSON.stringify(values)).digest("hex"),
			),
		);

		const labels = { "app.kubernetes.io/name": gatewayName };
		const securityContext = {
			allowPrivilegeEscalation: false,
			readOnlyRootFilesystem: true,
			capabilities: { drop: ["ALL"] },
		};
		const commonEnv = [
			{ name: "HOME", value: "/tmp" },
			{ name: "RCLONE_CONFIG", value: "/config/rclone.conf" },
			{ name: "RCLONE_CACHE_DIR", value: "/tmp/cache" },
		];
		const volumeMounts = [
			{ name: "config", mountPath: "/config" },
			{ name: "ssh", mountPath: "/ssh", readOnly: true },
			{ name: "tmp", mountPath: "/tmp" },
		];

		const deployment = new apps.v1.Deployment(
			gatewayName,
			{
				metadata: { name: gatewayName, namespace, labels },
				spec: {
					// Multipart upload state lives in memory: exactly one replica, never two at once.
					replicas: 1,
					strategy: { type: "Recreate" },
					selector: { matchLabels: labels },
					template: {
						metadata: { labels, annotations: { "checksum/config": checksum } },
						spec: {
							automountServiceAccountToken: false,
							securityContext: {
								runAsNonRoot: true,
								runAsUser: 65532,
								runAsGroup: 65532,
								fsGroup: 65532,
								seccompProfile: { type: "RuntimeDefault" },
							},
							initContainers: [
								{
									name: "render-config",
									image: rcloneImage,
									command: ["/bin/sh", "-c", renderConfigScript],
									env: [
										...commonEnv,
										...[
											"SFTP_HOST",
											"SFTP_USER",
											"SFTP_PATH",
											"SFTP_HOST_KEY_ALGORITHMS",
											"CRYPT_PASSWORD",
											"CRYPT_SALT",
										].map((key) => fromSecret("postgresql-backup-rclone", key)),
									],
									securityContext,
									resources: {
										requests: { cpu: "10m", memory: "32Mi" },
										limits: { memory: "128Mi" },
									},
									volumeMounts,
								},
							],
							containers: [
								{
									name: "rclone",
									image: rcloneImage,
									args: [
										"serve",
										"s3",
										"backup:",
										"--addr",
										`:${gatewayPort}`,
										// Acknowledge a PUT only once the object is on rsync.net.
										"--vfs-cache-mode",
										"off",
										"--multipart-streaming-buffer-total",
										"256M",
										"--retries",
										"5",
										"--low-level-retries",
										"20",
									],
									env: [
										...commonEnv,
										fromSecret("postgresql-backup-s3", "RCLONE_AUTH_KEY"),
									],
									ports: [{ name: "s3", containerPort: gatewayPort }],
									readinessProbe: {
										tcpSocket: { port: "s3" },
										periodSeconds: 10,
									},
									livenessProbe: {
										tcpSocket: { port: "s3" },
										initialDelaySeconds: 10,
										periodSeconds: 30,
										failureThreshold: 4,
									},
									securityContext,
									resources: {
										requests: { cpu: "20m", memory: "64Mi" },
										limits: { memory: "512Mi" },
									},
									volumeMounts,
								},
							],
							volumes: [
								{ name: "config", emptyDir: { medium: "Memory", sizeLimit: "1Mi" } },
								{
									name: "ssh",
									secret: {
										secretName: "postgresql-backup-rclone",
										defaultMode: 0o440,
										items: [
											{ key: "id_ed25519", path: "id_ed25519" },
											{ key: "known_hosts", path: "known_hosts" },
										],
									},
								},
								{ name: "tmp", emptyDir: { sizeLimit: "256Mi" } },
							],
						},
					},
				},
			},
			{ ...childOptions, dependsOn: [rcloneSecret, s3Credentials] },
		);

		const service = new core.v1.Service(
			gatewayName,
			{
				metadata: { name: gatewayName, namespace, labels },
				spec: {
					type: "ClusterIP",
					selector: labels,
					ports: [{ name: "s3", port: gatewayPort, targetPort: "s3" }],
				},
			},
			{ ...childOptions, dependsOn: [deployment] },
		);

		const objectStore = new apiextensions.CustomResource(
			backupObjectStoreName,
			{
				apiVersion: "barmancloud.cnpg.io/v1",
				kind: "ObjectStore",
				metadata: { name: backupObjectStoreName, namespace },
				spec: {
					retentionPolicy: settings.retentionPolicy,
					configuration: {
						destinationPath: `s3://${bucket}/`,
						endpointURL: interpolate`http://${gatewayName}.${namespace}.svc.cluster.local:${gatewayPort}`,
						s3Credentials: {
							accessKeyId: { name: "postgresql-backup-s3", key: "ACCESS_KEY_ID" },
							secretAccessKey: { name: "postgresql-backup-s3", key: "ACCESS_SECRET_KEY" },
						},
						// Server-side encryption is a no-op behind rclone; rclone crypt encrypts instead.
						wal: { compression: "gzip", maxParallel: 2 },
						data: { compression: "gzip", jobs: 2 },
					},
					instanceSidecarConfiguration: {
						env: [
							{ name: "AWS_DEFAULT_REGION", value: "us-east-1" },
							// Newer boto3 sends aws-chunked CRC trailers that S3-compatible servers often reject.
							{ name: "AWS_REQUEST_CHECKSUM_CALCULATION", value: "when_required" },
							{ name: "AWS_RESPONSE_CHECKSUM_VALIDATION", value: "when_required" },
						],
						resources: {
							requests: { cpu: "10m", memory: "64Mi" },
							limits: { memory: "256Mi" },
						},
					},
				},
			},
			{ ...childOptions, dependsOn: [plugin, s3Credentials, service] },
		);

		this.dependencies = [plugin, objectStore, service, deployment];
		this.registerOutputs({
			serverName: this.serverName,
			sshPublicKey: this.sshPublicKey,
		});
	}

	/** Values merged into the CNPG `cluster` chart. */
	public chartValues(): { plugins: unknown[]; recovery?: Record<string, unknown> } {
		const plugins = [
			{
				name: pluginName,
				enabled: true,
				isWALArchiver: true,
				parameters: {
					barmanObjectName: backupObjectStoreName,
					serverName: this.serverName,
				},
			},
		];
		const { recovery } = this.settings;
		if (recovery === undefined) {
			return { plugins };
		}
		return {
			plugins,
			recovery: {
				method: "plugin",
				clusterName: recovery.sourceServerName,
				pitrTarget: { time: recovery.targetTime ?? "" },
				pluginConfiguration: {
					name: pluginName,
					parameters: { barmanObjectName: backupObjectStoreName },
				},
				// Read from the same ObjectStore, under the source server name.
				objectStore: { create: false },
				secret: { create: false },
			},
		};
	}

	public scheduledBackup(
		namespace: Input<string>,
		cluster: Resource,
	): apiextensions.CustomResource {
		return new apiextensions.CustomResource(
			"postgresql-daily-backup",
			{
				apiVersion: "postgresql.cnpg.io/v1",
				kind: "ScheduledBackup",
				metadata: { name: "postgresql-daily", namespace },
				spec: {
					schedule: this.settings.schedule,
					immediate: true,
					backupOwnerReference: "self",
					cluster: { name: "postgresql" },
					method: "plugin",
					pluginConfiguration: { name: pluginName },
				},
			},
			{ parent: this, dependsOn: [cluster] },
		);
	}
}

// Builds rclone.conf (crypt over SFTP) with obscured passwords, then checks the remote is reachable.
const renderConfigScript = `set -eu
umask 077
cat > "$RCLONE_CONFIG" <<EOF
[rsyncnet]
type = sftp
host = $SFTP_HOST
user = $SFTP_USER
key_file = /ssh/id_ed25519
known_hosts_file = /ssh/known_hosts
shell_type = unix
host_key_algorithms = $SFTP_HOST_KEY_ALGORITHMS

[backup]
type = crypt
remote = rsyncnet:$SFTP_PATH
filename_encryption = standard
directory_name_encryption = true
password = $(rclone obscure "$CRYPT_PASSWORD")
password2 = $(rclone obscure "$CRYPT_SALT")
EOF
rclone mkdir "backup:${bucket}"
rclone lsd backup:
`;
