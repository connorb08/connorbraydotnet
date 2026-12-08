import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type SecretScope = "llm" | "mcp" | "space" | "git" | "agent";

export interface SecretSummary {
	key: string;
	scope: SecretScope;
	description: string;
	maskedValue: string;
	updatedAt: string;
	k8sSecretName: string;
}

export interface SecretStatus {
	configured: boolean;
	source: "vault" | "env" | "missing";
}

/** Well-defined read-only interface for resolving secrets across packages. */
export interface SecretsProvider {
	resolveSecret(key: string): string | null;
	getSecretStatus(key: string): SecretStatus;
}

interface StoredSecretEntry {
	scope: SecretScope;
	description: string;
	iv: string;
	tag: string;
	ciphertext: string;
	updatedAt: string;
}

interface VaultDiskFormat {
	version: 1;
	salt: string;
	entries: Record<string, StoredSecretEntry>;
}

function isVaultDiskFormat(value: unknown): value is VaultDiskFormat {
	return (
		typeof value === "object" &&
		value !== null &&
		"version" in value &&
		value.version === 1 &&
		"entries" in value &&
		Boolean(value.entries)
	);
}

export function maskSecret(val: string): string {
	if (!val) return "(empty)";
	if (val.length <= 6) return "••••••";
	return `${val.slice(0, 4)}••••${val.slice(-4)}`;
}

export function targetK8sSecretForKey(key: string, scope: SecretScope): string {
	if (scope === "space") return "space-secrets";
	if (scope === "git") return "git-sync-secrets";
	if (scope === "mcp") {
		if (key.startsWith("LIST_")) return "list-mcp-secrets";
		return "todo-mcp-secrets";
	}
	return "core-agent-secrets";
}

/** Read-only environment-backed SecretsProvider (used by core-agent-ts). */
export class EnvSecretsProvider implements SecretsProvider {
	resolveSecret(key: string): string | null {
		const val = process.env[key.trim()];
		return val && val.trim() !== "" ? val.trim() : null;
	}

	getSecretStatus(key: string): SecretStatus {
		return this.resolveSecret(key) !== null
			? { configured: true, source: "env" }
			: { configured: false, source: "missing" };
	}
}

/**
 * AES-256-GCM encrypted Secrets Vault with optional Kubernetes Secret patching
 * (used by the web control plane; never returns plaintext values to browsers).
 */
export class EncryptedVault implements SecretsProvider {
	private readonly vaultPath: string;
	private readonly masterKey: string;
	private readonly k8sNamespace: string;

	constructor(opts?: { vaultPath?: string; masterKey?: string; k8sNamespace?: string }) {
		this.vaultPath =
			opts?.vaultPath || process.env.VAULT_PATH || "/data/secrets.enc.json";
		this.masterKey =
			opts?.masterKey ||
			process.env.VAULT_MASTER_KEY ||
			"local-dev-vault-master-key-change-me";
		this.k8sNamespace = opts?.k8sNamespace || process.env.K8S_NAMESPACE || "agent-stack";
	}

	private deriveKey(saltHex: string): Buffer {
		return crypto.scryptSync(this.masterKey, Buffer.from(saltHex, "hex"), 32);
	}

	private load(): VaultDiskFormat {
		if (fs.existsSync(this.vaultPath)) {
			try {
				const parsed: unknown = JSON.parse(fs.readFileSync(this.vaultPath, "utf8"));
				if (isVaultDiskFormat(parsed)) return parsed;
			} catch (err) {
				console.error("[secrets] Failed to read vault, re-initializing:", err);
			}
		}
		return {
			version: 1,
			salt: crypto.randomBytes(16).toString("hex"),
			entries: {},
		};
	}

	private save(vault: VaultDiskFormat): void {
		fs.mkdirSync(path.dirname(this.vaultPath), { recursive: true });
		const tmp = `${this.vaultPath}.tmp.${process.pid}`;
		fs.writeFileSync(tmp, JSON.stringify(vault, null, 2), { mode: 0o600 });
		fs.renameSync(tmp, this.vaultPath);
	}

	private encrypt(plain: string, key: Buffer) {
		const iv = crypto.randomBytes(12);
		const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
		const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
		return {
			iv: iv.toString("hex"),
			tag: cipher.getAuthTag().toString("hex"),
			ciphertext: encrypted.toString("hex"),
		};
	}

	private decrypt(entry: StoredSecretEntry, key: Buffer): string {
		const decipher = crypto.createDecipheriv(
			"aes-256-gcm",
			key,
			Buffer.from(entry.iv, "hex"),
		);
		decipher.setAuthTag(Buffer.from(entry.tag, "hex"));
		return Buffer.concat([
			decipher.update(Buffer.from(entry.ciphertext, "hex")),
			decipher.final(),
		]).toString("utf8");
	}

	resolveSecret(key: string): string | null {
		const cleanKey = key.trim();
		if (!cleanKey) return null;
		const vault = this.load();
		const entry = vault.entries[cleanKey];
		if (entry) {
			try {
				return this.decrypt(entry, this.deriveKey(vault.salt));
			} catch {
				return null;
			}
		}
		const envVal = process.env[cleanKey];
		return envVal && envVal.trim() !== "" ? envVal.trim() : null;
	}

	getSecretStatus(key: string): SecretStatus {
		const cleanKey = key.trim();
		if (!cleanKey) return { configured: false, source: "missing" };
		const vault = this.load();
		if (vault.entries[cleanKey]) return { configured: true, source: "vault" };
		if (process.env[cleanKey] && process.env[cleanKey].trim() !== "") {
			return { configured: true, source: "env" };
		}
		return { configured: false, source: "missing" };
	}

	listSecrets(): SecretSummary[] {
		const vault = this.load();
		const encKey = this.deriveKey(vault.salt);
		const out: SecretSummary[] = [];

		for (const [k, entry] of Object.entries(vault.entries)) {
			let masked = "••••••••";
			try {
				masked = maskSecret(this.decrypt(entry, encKey));
			} catch {
				masked = "(decrypt error)";
			}
			out.push({
				key: k,
				scope: entry.scope,
				description: entry.description,
				maskedValue: masked,
				updatedAt: entry.updatedAt,
				k8sSecretName: targetK8sSecretForKey(k, entry.scope),
			});
		}
		return out.toSorted(
			(a, b) => a.scope.localeCompare(b.scope) || a.key.localeCompare(b.key),
		);
	}

	async setSecret(input: {
		key: string;
		value: string;
		scope: SecretScope;
		description?: string;
	}): Promise<{ synced: boolean; note: string }> {
		const cleanKey = input.key
			.trim()
			.toUpperCase()
			.replace(/[^A-Z0-9_]/g, "_");
		if (!cleanKey)
			throw new Error("Secret key must contain letters, numbers, or underscores");
		if (!input.value) throw new Error("Secret value cannot be empty");

		const vault = this.load();
		const enc = this.encrypt(input.value, this.deriveKey(vault.salt));
		vault.entries[cleanKey] = {
			scope: input.scope,
			description: (input.description || "").trim(),
			...enc,
			updatedAt: new Date().toISOString(),
		};
		this.save(vault);

		return this.patchK8sSecret(
			targetK8sSecretForKey(cleanKey, input.scope),
			cleanKey,
			input.value,
		);
	}

	async deleteSecret(key: string): Promise<{ synced: boolean; note: string }> {
		const vault = this.load();
		const existing = vault.entries[key];
		if (!existing) return { synced: false, note: "Secret not found" };
		const secretName = targetK8sSecretForKey(key, existing.scope);
		delete vault.entries[key];
		this.save(vault);
		return this.patchK8sSecret(secretName, key, null);
	}

	private async patchK8sSecret(
		secretName: string,
		key: string,
		value: string | null,
	): Promise<{ synced: boolean; note: string }> {
		const saTokenPath = "/var/run/secrets/kubernetes.io/serviceaccount/token";
		const k8sHost = process.env.KUBERNETES_SERVICE_HOST;
		const k8sPort = process.env.KUBERNETES_SERVICE_PORT || "443";
		if (!k8sHost || !fs.existsSync(saTokenPath)) {
			return {
				synced: false,
				note: "Saved to encrypted local vault (not running in Kubernetes)",
			};
		}

		try {
			const token = fs.readFileSync(saTokenPath, "utf8").trim();
			const url = `https://${k8sHost}:${k8sPort}/api/v1/namespaces/${this.k8sNamespace}/secrets/${secretName}`;
			const patchBody =
				value === null
					? { data: { [key]: null } }
					: { data: { [key]: Buffer.from(value, "utf8").toString("base64") } };

			const res = await fetch(url, {
				method: "PATCH",
				headers: {
					Authorization: `Bearer ${token}`,
					"Content-Type": "application/strategic-merge-patch+json",
				},
				body: JSON.stringify(patchBody),
			});
			if (!res.ok) {
				const text = await res.text();
				return {
					synced: false,
					note: `Vault saved; K8s patch failed (${res.status}): ${text.slice(0, 160)}`,
				};
			}
			return {
				synced: true,
				note: `Synced encrypted vault + Kubernetes Secret ${secretName}`,
			};
		} catch (err) {
			return { synced: false, note: `Vault saved; K8s sync error: ${String(err)}` };
		}
	}
}
