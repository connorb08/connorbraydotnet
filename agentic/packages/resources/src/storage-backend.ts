import {
	WORKSPACE_DOCUMENT_SCHEMA_VERSION,
	defaultMarkdownCodec,
	exportDocumentsToMarkdownBundle,
	slugifyEntityId,
	type TopLevelDocument,
	type TopLevelDocumentKind,
	type WorkspaceDocumentCodec,
	type WorkspaceDocumentOf,
	type WorkspaceEntityKind,
	type WorkspaceJsonSnapshot,
	type WorkspaceMarkdownBundle,
} from "./document-schema";
import fs from "node:fs";
import path from "node:path";

export type WorkspaceStorageDriver = "filesystem" | "database" | "s3" | "git" | "memory";

export interface StorageBackendCapabilities {
	/** Backend stores/exports canonical `.md` files with YAML frontmatter. */
	supportsMarkdownExport: boolean;
	/** Backend stores or mirrors structured JSON representations of documents. */
	supportsJsonMirror: boolean;
	/** Backend supports native revision history / snapshots (e.g. Git, DB audit log, S3 versioning). */
	supportsVersioning: boolean;
	/** Backend guarantees atomic multi-file or single-document writes. */
	supportsAtomicWrites: boolean;
	/** True when the backend is mounted read-only (e.g. immutable ConfigMap). */
	readOnly: boolean;
}

export interface StorageHealthStatus {
	ok: boolean;
	driver: WorkspaceStorageDriver;
	location: string;
	message?: string;
}

export interface StorageDriverInfo {
	driver: WorkspaceStorageDriver;
	label: string;
	status: "active" | "planned";
	description: string;
	capabilities: StorageBackendCapabilities;
}

export interface WorkspaceBackendDescriptor {
	id: string;
	driver: WorkspaceStorageDriver;
	label: string;
	location: string;
	jsonMirrorEnabled: boolean;
	capabilities: StorageBackendCapabilities;
}

/**
 * Pluggable storage contract for workspace files (`agents/*.md`, `skills/*.md`,
 * `workflows/*.md`, `SOUL.md`, `MEMORY.md`).
 *
 * Implementations may store canonical Markdown files directly (Filesystem, Git),
 * or store structured JSON records in a Database (Postgres/SQLite/D1) or Object Store
 * (S3/Cloudflare R2) while always supporting lossless `.md` export for portability
 * and hot-reload compatibility with `core-agent-ts`.
 */
export interface WorkspaceStorageBackend {
	readonly id: string;
	readonly driver: WorkspaceStorageDriver;
	readonly capabilities: StorageBackendCapabilities;
	readonly codec: WorkspaceDocumentCodec;

	describe(): WorkspaceBackendDescriptor;
	healthCheck(): Promise<StorageHealthStatus>;

	listDocuments<K extends WorkspaceEntityKind>(
		kind: K,
	): Promise<WorkspaceDocumentOf<K>[]>;
	getDocument<K extends WorkspaceEntityKind>(
		kind: K,
		id: string,
	): Promise<WorkspaceDocumentOf<K> | null>;
	saveDocument<K extends WorkspaceEntityKind>(
		doc: WorkspaceDocumentOf<K>,
	): Promise<WorkspaceDocumentOf<K>>;
	deleteDocument(kind: WorkspaceEntityKind, id: string): Promise<void>;

	readTopLevel(kind: TopLevelDocumentKind): Promise<TopLevelDocument>;
	writeTopLevel(kind: TopLevelDocumentKind, content: string): Promise<TopLevelDocument>;

	/** Export a single entity as a portable `.md` file with YAML frontmatter. */
	exportMarkdown(
		kind: WorkspaceEntityKind,
		id: string,
	): Promise<{ filename: string; content: string } | null>;
	/** Export the entire workspace as a map of relative `.md` paths -> Markdown content. */
	exportAllMarkdown(): Promise<WorkspaceMarkdownBundle>;
	/** Export the entire workspace as a structured JSON snapshot. */
	exportJsonSnapshot(): Promise<WorkspaceJsonSnapshot>;
}

export interface FilesystemBackendConfig {
	driver: "filesystem";
	id?: string;
	/** Root workspace directory containing `agents/`, `skills/`, `workflows/`, `SOUL.md`, `MEMORY.md`. */
	rootDir: string;
	/**
	 * Optional directory where structured JSON mirrors (`agents/<id>.json`, etc.)
	 * are written alongside canonical `.md` files.
	 */
	jsonMirrorDir?: string;
	readOnly?: boolean;
}

export interface DatabaseBackendConfig {
	driver: "database";
	id?: string;
	/** Connection URL (PostgreSQL, SQLite, Turso/LibSQL, or Cloudflare D1 binding name). */
	connectionUrl: string;
	tablePrefix?: string;
}

export interface S3BackendConfig {
	driver: "s3";
	id?: string;
	bucket: string;
	endpoint?: string;
	region?: string;
	prefix?: string;
	/** Whether objects are stored as `.json` (exported to `.md` on demand) or `.md`. */
	objectFormat?: "md" | "json";
}

export interface GitBackendConfig {
	driver: "git";
	id?: string;
	repoUrl: string;
	branch?: string;
	localCacheDir: string;
	authorName?: string;
	authorEmail?: string;
}

export interface MemoryBackendConfig {
	driver: "memory";
	id?: string;
	initialMarkdown?: WorkspaceMarkdownBundle;
}

export type WorkspaceBackendConfig =
	| FilesystemBackendConfig
	| DatabaseBackendConfig
	| S3BackendConfig
	| GitBackendConfig
	| MemoryBackendConfig;

export const SUPPORTED_STORAGE_DRIVERS: readonly StorageDriverInfo[] = [
	{
		driver: "filesystem",
		label: "Local Filesystem (.md + optional JSON mirror)",
		status: "active",
		description:
			"Stores canonical Markdown files on disk for direct sharing, Git sync, and core-agent hot-reload. Optionally mirrors structured JSON.",
		capabilities: {
			supportsMarkdownExport: true,
			supportsJsonMirror: true,
			supportsVersioning: false,
			supportsAtomicWrites: true,
			readOnly: false,
		},
	},
	{
		driver: "database",
		label: "SQL / Document Database (Postgres, SQLite, D1)",
		status: "planned",
		description:
			"Store workspace entities as indexed JSON rows with audit history and multi-tenant isolation, exporting `.md` bundles on demand.",
		capabilities: {
			supportsMarkdownExport: true,
			supportsJsonMirror: true,
			supportsVersioning: true,
			supportsAtomicWrites: true,
			readOnly: false,
		},
	},
	{
		driver: "s3",
		label: "S3 / Cloudflare R2 Object Storage",
		status: "planned",
		description:
			"Store versioned `.md` or `.json` workspace objects in an S3-compatible bucket with presigned sharing and ETag concurrency checks.",
		capabilities: {
			supportsMarkdownExport: true,
			supportsJsonMirror: true,
			supportsVersioning: true,
			supportsAtomicWrites: true,
			readOnly: false,
		},
	},
	{
		driver: "git",
		label: "Git Repository (Direct Commit & Branch Sync)",
		status: "planned",
		description:
			"Read and commit `.md` files directly against a Git repository with branch previews, diffs, and pull-request workflows.",
		capabilities: {
			supportsMarkdownExport: true,
			supportsJsonMirror: false,
			supportsVersioning: true,
			supportsAtomicWrites: true,
			readOnly: false,
		},
	},
	{
		driver: "memory",
		label: "In-Memory (Testing & Ephemeral Previews)",
		status: "active",
		description:
			"Ephemeral in-memory workspace store useful for unit tests and dry-run sandboxes.",
		capabilities: {
			supportsMarkdownExport: true,
			supportsJsonMirror: true,
			supportsVersioning: false,
			supportsAtomicWrites: true,
			readOnly: false,
		},
	},
] as const;

export class FilesystemWorkspaceBackend implements WorkspaceStorageBackend {
	readonly id: string;
	readonly driver = "filesystem" as const;
	readonly capabilities: StorageBackendCapabilities;
	readonly codec: WorkspaceDocumentCodec;

	private readonly rootDir: string;
	private readonly jsonMirrorDir?: string;

	constructor(
		config: Omit<FilesystemBackendConfig, "driver">,
		codec = defaultMarkdownCodec,
	) {
		this.id = config.id || "local-fs";
		this.rootDir = path.resolve(config.rootDir);
		this.jsonMirrorDir = config.jsonMirrorDir
			? path.resolve(config.jsonMirrorDir)
			: undefined;
		this.codec = codec;
		this.capabilities = {
			supportsMarkdownExport: true,
			supportsJsonMirror: Boolean(this.jsonMirrorDir),
			supportsVersioning: false,
			supportsAtomicWrites: true,
			readOnly: Boolean(config.readOnly),
		};
	}

	describe(): WorkspaceBackendDescriptor {
		return {
			id: this.id,
			driver: this.driver,
			label: "Local Filesystem (.md)",
			location: this.rootDir,
			jsonMirrorEnabled: Boolean(this.jsonMirrorDir),
			capabilities: this.capabilities,
		};
	}

	async healthCheck(): Promise<StorageHealthStatus> {
		const exists = fs.existsSync(this.rootDir);
		return {
			ok: exists,
			driver: this.driver,
			location: this.rootDir,
			message: exists
				? "Workspace directory accessible"
				: "Workspace directory does not exist yet",
		};
	}

	async listDocuments<K extends WorkspaceEntityKind>(
		kind: K,
	): Promise<WorkspaceDocumentOf<K>[]> {
		const dir = path.join(this.rootDir, kind);
		if (!fs.existsSync(dir)) return [];

		return fs
			.readdirSync(dir)
			.filter((f) => f.endsWith(".md") && !f.startsWith("."))
			.toSorted()
			.map((filename) => {
				const full = path.join(dir, filename);
				const raw = fs.readFileSync(full, "utf8");
				const stat = fs.statSync(full);
				return this.codec.parseMarkdown(kind, filename, raw, stat.mtime.toISOString());
			});
	}

	async getDocument<K extends WorkspaceEntityKind>(
		kind: K,
		id: string,
	): Promise<WorkspaceDocumentOf<K> | null> {
		const cleanId = slugifyEntityId(id);
		const filename = `${cleanId}.md`;
		const full = path.join(this.rootDir, kind, filename);
		if (!fs.existsSync(full)) return null;
		const raw = fs.readFileSync(full, "utf8");
		const stat = fs.statSync(full);
		return this.codec.parseMarkdown(kind, filename, raw, stat.mtime.toISOString());
	}

	async saveDocument<K extends WorkspaceEntityKind>(
		doc: WorkspaceDocumentOf<K>,
	): Promise<WorkspaceDocumentOf<K>> {
		if (this.capabilities.readOnly) {
			throw new Error(`Workspace backend "${this.id}" is read-only`);
		}
		const cleanId = slugifyEntityId(doc.id || doc.metadata.name);
		const filename = `${cleanId}.md`;
		const normalizedDoc = {
			...doc,
			id: cleanId,
			filename,
			updatedAt: new Date().toISOString(),
		} as WorkspaceDocumentOf<K>;

		const markdown = this.codec.toMarkdown(normalizedDoc);
		const dir = path.join(this.rootDir, doc.kind);
		fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(path.join(dir, filename), markdown.replace(/\r\n/g, "\n"), "utf8");

		if (this.jsonMirrorDir) {
			const mirrorDir = path.join(this.jsonMirrorDir, doc.kind);
			fs.mkdirSync(mirrorDir, { recursive: true });
			fs.writeFileSync(
				path.join(mirrorDir, `${cleanId}.json`),
				`${this.codec.toJson(normalizedDoc, true)}\n`,
				"utf8",
			);
		}

		return normalizedDoc;
	}

	async deleteDocument(kind: WorkspaceEntityKind, id: string): Promise<void> {
		if (this.capabilities.readOnly) {
			throw new Error(`Workspace backend "${this.id}" is read-only`);
		}
		const cleanId = slugifyEntityId(id);
		const mdPath = path.join(this.rootDir, kind, `${cleanId}.md`);
		if (fs.existsSync(mdPath)) {
			fs.unlinkSync(mdPath);
		}
		if (this.jsonMirrorDir) {
			const jsonPath = path.join(this.jsonMirrorDir, kind, `${cleanId}.json`);
			if (fs.existsSync(jsonPath)) {
				fs.unlinkSync(jsonPath);
			}
		}
	}

	async readTopLevel(kind: TopLevelDocumentKind): Promise<TopLevelDocument> {
		const full = path.join(this.rootDir, kind);
		if (!fs.existsSync(full)) {
			return { kind, filename: kind, content: "" };
		}
		const stat = fs.statSync(full);
		return {
			kind,
			filename: kind,
			content: fs.readFileSync(full, "utf8"),
			updatedAt: stat.mtime.toISOString(),
		};
	}

	async writeTopLevel(
		kind: TopLevelDocumentKind,
		content: string,
	): Promise<TopLevelDocument> {
		if (this.capabilities.readOnly) {
			throw new Error(`Workspace backend "${this.id}" is read-only`);
		}
		fs.mkdirSync(this.rootDir, { recursive: true });
		const full = path.join(this.rootDir, kind);
		const normalized = content.replace(/\r\n/g, "\n");
		fs.writeFileSync(full, normalized, "utf8");
		return {
			kind,
			filename: kind,
			content: normalized,
			updatedAt: new Date().toISOString(),
		};
	}

	async exportMarkdown(
		kind: WorkspaceEntityKind,
		id: string,
	): Promise<{ filename: string; content: string } | null> {
		const doc = await this.getDocument(kind, id);
		if (!doc) return null;
		return {
			filename: doc.filename,
			content: this.codec.toMarkdown(doc),
		};
	}

	async exportAllMarkdown(): Promise<WorkspaceMarkdownBundle> {
		const [agents, skills, workflows, soul, memory] = await Promise.all([
			this.listDocuments("agents"),
			this.listDocuments("skills"),
			this.listDocuments("workflows"),
			this.readTopLevel("SOUL.md"),
			this.readTopLevel("MEMORY.md"),
		]);
		return exportDocumentsToMarkdownBundle({
			agents,
			skills,
			workflows,
			topLevel: {
				"SOUL.md": soul.content,
				"MEMORY.md": memory.content,
			},
		});
	}

	async exportJsonSnapshot(): Promise<WorkspaceJsonSnapshot> {
		const [agents, skills, workflows, soul, memory] = await Promise.all([
			this.listDocuments("agents"),
			this.listDocuments("skills"),
			this.listDocuments("workflows"),
			this.readTopLevel("SOUL.md"),
			this.readTopLevel("MEMORY.md"),
		]);
		return {
			schemaVersion: WORKSPACE_DOCUMENT_SCHEMA_VERSION,
			exportedAt: new Date().toISOString(),
			topLevel: {
				"SOUL.md": soul.content,
				"MEMORY.md": memory.content,
			},
			agents,
			skills,
			workflows,
		};
	}
}

export class InMemoryWorkspaceBackend implements WorkspaceStorageBackend {
	readonly id: string;
	readonly driver = "memory" as const;
	readonly capabilities: StorageBackendCapabilities = {
		supportsMarkdownExport: true,
		supportsJsonMirror: true,
		supportsVersioning: false,
		supportsAtomicWrites: true,
		readOnly: false,
	};
	readonly codec: WorkspaceDocumentCodec;

	private readonly docs: {
		[K in WorkspaceEntityKind]: Map<string, WorkspaceDocumentOf<K>>;
	} = {
		agents: new Map(),
		skills: new Map(),
		workflows: new Map(),
	};
	private readonly topLevel: Record<TopLevelDocumentKind, TopLevelDocument> = {
		"SOUL.md": { kind: "SOUL.md", filename: "SOUL.md", content: "" },
		"MEMORY.md": { kind: "MEMORY.md", filename: "MEMORY.md", content: "" },
	};

	constructor(
		config?: Omit<MemoryBackendConfig, "driver">,
		codec = defaultMarkdownCodec,
	) {
		this.id = config?.id || "in-memory";
		this.codec = codec;
		if (config?.initialMarkdown) {
			for (const [relPath, raw] of Object.entries(config.initialMarkdown)) {
				if (relPath === "SOUL.md" || relPath === "MEMORY.md") {
					this.topLevel[relPath] = { kind: relPath, filename: relPath, content: raw };
				} else {
					const [kind, filename] = relPath.split("/");
					if (
						(kind === "agents" || kind === "skills" || kind === "workflows") &&
						filename
					) {
						const parsed = this.codec.parseMarkdown(kind, filename, raw);
						this.docsOf(kind).set(parsed.id, parsed);
					}
				}
			}
		}
	}

	private docsOf<K extends WorkspaceEntityKind>(
		kind: K,
	): Map<string, WorkspaceDocumentOf<K>> {
		return this.docs[kind];
	}

	describe(): WorkspaceBackendDescriptor {
		return {
			id: this.id,
			driver: this.driver,
			label: "In-Memory Workspace",
			location: "memory://workspace",
			jsonMirrorEnabled: true,
			capabilities: this.capabilities,
		};
	}

	async healthCheck(): Promise<StorageHealthStatus> {
		return { ok: true, driver: this.driver, location: "memory://workspace" };
	}

	async listDocuments<K extends WorkspaceEntityKind>(
		kind: K,
	): Promise<WorkspaceDocumentOf<K>[]> {
		return [...this.docsOf(kind).values()].toSorted((a, b) =>
			a.filename.localeCompare(b.filename),
		);
	}

	async getDocument<K extends WorkspaceEntityKind>(
		kind: K,
		id: string,
	): Promise<WorkspaceDocumentOf<K> | null> {
		const cleanId = slugifyEntityId(id);
		return this.docsOf(kind).get(cleanId) ?? null;
	}

	async saveDocument<K extends WorkspaceEntityKind>(
		doc: WorkspaceDocumentOf<K>,
	): Promise<WorkspaceDocumentOf<K>> {
		const cleanId = slugifyEntityId(doc.id || doc.metadata.name);
		const saved = {
			...doc,
			id: cleanId,
			filename: `${cleanId}.md`,
			updatedAt: new Date().toISOString(),
		} as WorkspaceDocumentOf<K>;
		this.docsOf(doc.kind).set(cleanId, saved);
		return saved;
	}

	async deleteDocument(kind: WorkspaceEntityKind, id: string): Promise<void> {
		this.docsOf(kind).delete(slugifyEntityId(id));
	}

	async readTopLevel(kind: TopLevelDocumentKind): Promise<TopLevelDocument> {
		return this.topLevel[kind];
	}

	async writeTopLevel(
		kind: TopLevelDocumentKind,
		content: string,
	): Promise<TopLevelDocument> {
		const doc: TopLevelDocument = {
			kind,
			filename: kind,
			content: content.replace(/\r\n/g, "\n"),
			updatedAt: new Date().toISOString(),
		};
		this.topLevel[kind] = doc;
		return doc;
	}

	async exportMarkdown(
		kind: WorkspaceEntityKind,
		id: string,
	): Promise<{ filename: string; content: string } | null> {
		const doc = await this.getDocument(kind, id);
		if (!doc) return null;
		return { filename: doc.filename, content: this.codec.toMarkdown(doc) };
	}

	async exportAllMarkdown(): Promise<WorkspaceMarkdownBundle> {
		return exportDocumentsToMarkdownBundle({
			agents: await this.listDocuments("agents"),
			skills: await this.listDocuments("skills"),
			workflows: await this.listDocuments("workflows"),
			topLevel: {
				"SOUL.md": this.topLevel["SOUL.md"].content,
				"MEMORY.md": this.topLevel["MEMORY.md"].content,
			},
		});
	}

	async exportJsonSnapshot(): Promise<WorkspaceJsonSnapshot> {
		return {
			schemaVersion: WORKSPACE_DOCUMENT_SCHEMA_VERSION,
			exportedAt: new Date().toISOString(),
			topLevel: {
				"SOUL.md": this.topLevel["SOUL.md"].content,
				"MEMORY.md": this.topLevel["MEMORY.md"].content,
			},
			agents: await this.listDocuments("agents"),
			skills: await this.listDocuments("skills"),
			workflows: await this.listDocuments("workflows"),
		};
	}
}

/**
 * Factory for instantiating a WorkspaceStorageBackend from configuration.
 *
 * NOTE: `database`, `s3`, and `git` drivers are intentionally modeled in the
 * config union and `WorkspaceStorageBackend` interface so they can be added
 * without changing any web routes, forms, or policy compilation code.
 */
export function createWorkspaceBackend(
	config: WorkspaceBackendConfig,
): WorkspaceStorageBackend {
	switch (config.driver) {
		case "filesystem":
			return new FilesystemWorkspaceBackend(config);
		case "memory":
			return new InMemoryWorkspaceBackend(config);
		case "database":
			throw new Error(
				`DatabaseWorkspaceBackend (${config.connectionUrl}) is not yet wired. Implement WorkspaceStorageBackend against Postgres/SQLite/D1 (see agentic/docs/STORAGE_BACKENDS.md).`,
			);
		case "s3":
			throw new Error(
				`S3WorkspaceBackend (s3://${config.bucket}) is not yet wired. Implement WorkspaceStorageBackend using @aws-sdk/client-s3 (see agentic/docs/STORAGE_BACKENDS.md).`,
			);
		case "git":
			throw new Error(
				`GitWorkspaceBackend (${config.repoUrl}) is not yet wired. Implement WorkspaceStorageBackend using isomorphic-git or git CLI (see agentic/docs/STORAGE_BACKENDS.md).`,
			);
		default: {
			const unknownConfig: never = config;
			throw new Error(
				`Unknown workspace storage driver: ${JSON.stringify(unknownConfig)}`,
			);
		}
	}
}
