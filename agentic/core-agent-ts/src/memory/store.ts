import type { Config } from "../config/config.ts";
import type { Content } from "@google/genai";
import {
	FunctionTool,
	InMemoryMemoryService,
	type BaseMemoryService,
	type BaseTool,
	type MemoryEntry,
	type SearchMemoryRequest,
	type SearchMemoryResponse,
	type Session,
	type ToolContext,
} from "@google/adk";
import { Database } from "bun:sqlite";
import crypto from "node:crypto";
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	statSync,
	writeFileSync,
} from "node:fs";
import path from "node:path";
import { z } from "zod";

interface MemoryRow {
	id: string;
	app_name: string;
	user_id: string;
	author: string;
	topic: string;
	content: string;
	created_at: string;
}

/**
 * HybridMemoryStore combines:
 *  1. Curated Markdown memory (workspace/MEMORY.md + workspace/memory/YYYY-MM-DD.md)
 *  2. Archival SQLite memory implementing ADK BaseMemoryService
 */
export class HybridMemoryStore implements BaseMemoryService {
	private readonly workspaceDir: string;
	private readonly db: Database | null;
	private readonly fallback: InMemoryMemoryService;

	constructor(cfg: Config) {
		this.workspaceDir = cfg.workspaceDir;
		this.fallback = new InMemoryMemoryService();
		this.db = null;

		if (cfg.sessionBackend === "memory" || !cfg.sessionDbPath) {
			console.log("[memory] Using MEMORY.md + in-memory archival store");
			return;
		}

		try {
			mkdirSync(path.dirname(cfg.sessionDbPath), { recursive: true });
			const db = new Database(cfg.sessionDbPath, { create: true });
			db.exec("PRAGMA busy_timeout = 5000;");
			db.exec("PRAGMA journal_mode = WAL;");
			db.exec(`
        CREATE TABLE IF NOT EXISTS adk_memories (
          id TEXT PRIMARY KEY,
          app_name TEXT NOT NULL,
          user_id TEXT NOT NULL,
          author TEXT NOT NULL,
          topic TEXT NOT NULL,
          content TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_adk_memories_app ON adk_memories (app_name);
        CREATE INDEX IF NOT EXISTS idx_adk_memories_user ON adk_memories (user_id);
        CREATE INDEX IF NOT EXISTS idx_adk_memories_topic ON adk_memories (topic);
        CREATE INDEX IF NOT EXISTS idx_adk_memories_created ON adk_memories (created_at);
      `);
			this.db = db;
			console.log(
				`[memory] Hybrid memory active: ${cfg.workspaceDir}/MEMORY.md + SQLite archival store (${cfg.sessionDbPath})`,
			);
		} catch (err) {
			console.warn(
				`[memory] WARN: open sqlite failed (${err instanceof Error ? err.message : String(err)}); using in-memory archival fallback`,
			);
		}
	}

	close(): void {
		this.db?.close();
	}

	/** Reads workspace/MEMORY.md for system-prompt injection. */
	readCuratedMemory(): string {
		const memPath = path.join(this.workspaceDir, "MEMORY.md");
		if (!existsSync(memPath)) return "";
		try {
			return readFileSync(memPath, "utf8").trim();
		} catch {
			return "";
		}
	}

	/** Implements ADK BaseMemoryService.addSessionToMemory. */
	async addSessionToMemory(session: Session): Promise<void> {
		if (!session) return;
		if (!this.db) {
			await this.fallback.addSessionToMemory(session);
			return;
		}

		const stmt = this.db.query(
			`INSERT OR IGNORE INTO adk_memories (id, app_name, user_id, author, topic, content, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
		);

		for (const ev of session.events ?? []) {
			if (!ev?.content) continue;
			const text = extractText(ev.content);
			if (!text) continue;
			const createdAt = ev.timestamp
				? new Date(ev.timestamp).toISOString()
				: new Date().toISOString();
			stmt.run(
				newMemId(),
				session.appName,
				session.userId,
				ev.author ?? "agent",
				`session:${session.id}`,
				text,
				createdAt,
			);
		}
	}

	/**
	 * Implements ADK BaseMemoryService.searchMemory by searching SQLite archival
	 * memories plus Markdown memory files (MEMORY.md & memory/*.md).
	 */
	async searchMemory(req: SearchMemoryRequest): Promise<SearchMemoryResponse> {
		if (!req) return { memories: [] };
		const terms = tokenize(req.query ?? "");
		const entries: MemoryEntry[] = [];

		// 1. Search curated MEMORY.md & memory/*.md
		entries.push(...this.searchMarkdownFiles(terms));

		// 2. Search SQLite archival records
		if (!this.db) {
			const fb = await this.fallback.searchMemory(req);
			if (fb?.memories) {
				entries.push(...fb.memories);
			}
			return { memories: entries };
		}

		const whereClauses: string[] = [];
		const params: string[] = [];

		if (req.userId) {
			whereClauses.push("(user_id = ? OR user_id = '')");
			params.push(req.userId);
		}
		if (terms.length > 0) {
			const termClauses: string[] = [];
			for (const t of terms) {
				const like = `%${t}%`;
				termClauses.push("(LOWER(content) LIKE ? OR LOWER(topic) LIKE ?)");
				params.push(like, like);
			}
			whereClauses.push(`(${termClauses.join(" OR ")})`);
		}

		const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";
		const rows = this.db
			.query<MemoryRow, string[]>(
				`SELECT id, app_name, user_id, author, topic, content, created_at FROM adk_memories ${whereSql} ORDER BY created_at DESC LIMIT 50`,
			)
			.all(...params);

		for (const r of rows) {
			entries.push({
				id: r.id,
				author: r.author,
				timestamp: r.created_at,
				content: {
					role: "model",
					parts: [{ text: `[${r.topic}] ${r.content}` }],
				},
				customMetadata: {
					topic: r.topic,
					source: "sqlite",
				},
			});
		}

		return { memories: entries };
	}

	/** Writes a structured fact directly to SQLite adk_memories. */
	storeArchivalFact(
		appName: string,
		userId: string,
		topic: string,
		content: string,
	): string {
		const id = newMemId();
		if (!this.db) return id;
		this.db
			.query(
				`INSERT INTO adk_memories (id, app_name, user_id, author, topic, content, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
			)
			.run(
				id,
				appName,
				userId,
				"agent",
				topic.trim(),
				content.trim(),
				new Date().toISOString(),
			);
		return id;
	}

	/** Appends a durable bullet point to workspace/MEMORY.md. */
	appendCuratedMemory(section: string, fact: string): void {
		const memPath = path.join(this.workspaceDir, "MEMORY.md");
		mkdirSync(this.workspaceDir, { recursive: true });

		let content = "";
		if (existsSync(memPath)) {
			content = readFileSync(memPath, "utf8").replace(/\n+$/, "");
		}
		if (!content) {
			content = "# MEMORY — Curated Long-Term Facts & Preferences";
		}

		const trimmedSection = section.trim();
		const trimmedFact = fact.trim();
		const line = `- ${trimmedFact}`;

		if (trimmedSection) {
			const header = `## ${trimmedSection}`;
			if (content.includes(header)) {
				content = content.replace(header, `${header}\n${line}`);
			} else {
				content = `${content}\n\n${header}\n${line}`;
			}
		} else {
			content = `${content}\n${line}`;
		}

		writeFileSync(memPath, `${content}\n`, "utf8");
	}

	/** Appends a timestamped note to workspace/memory/YYYY-MM-DD.md. */
	appendDailyNote(note: string): string {
		const dayDir = path.join(this.workspaceDir, "memory");
		mkdirSync(dayDir, { recursive: true });

		const now = new Date();
		const today = now.toISOString().slice(0, 10);
		const ts = `${now.toISOString().slice(11, 16)}Z`;
		const notePath = path.join(dayDir, `${today}.md`);

		let body = "";
		if (existsSync(notePath)) {
			body = readFileSync(notePath, "utf8").replace(/\n+$/, "");
		}
		if (!body) {
			body = `# Daily Notes — ${today}`;
		}
		body = `${body}\n- [${ts}] ${note.trim()}\n`;
		writeFileSync(notePath, body, "utf8");
		return path.join("memory", `${today}.md`);
	}

	/** Returns built-in ADK memory tools according to permission level ("read-only" or "read-write"). */
	tools(level: string): BaseTool[] {
		const normalized = level.trim().toLowerCase();
		if (!normalized || normalized === "none") {
			return [];
		}

		const readTool = new FunctionTool({
			name: "read_memory",
			description:
				"Read curated long-term preferences from workspace/MEMORY.md and list recent daily notes.",
			parameters: z.object({}),
			execute: () => {
				const dayDir = path.join(this.workspaceDir, "memory");
				let notes: string[] = [];
				if (existsSync(dayDir)) {
					notes = readdirSync(dayDir)
						.filter((name) => name.endsWith(".md"))
						.toSorted()
						.toReversed()
						.slice(0, 7);
				}
				return {
					memory_md: this.readCuratedMemory(),
					recent_notes: notes,
				};
			},
		});

		const searchTool = new FunctionTool({
			name: "search_memory",
			description:
				"Search both archival SQLite memory and Markdown memory files (MEMORY.md & daily notes) for past facts or decisions.",
			parameters: z.object({
				query: z.string().describe("Search query terms"),
			}),
			execute: async ({ query }, toolContext?: ToolContext) => {
				const resp = await this.searchMemory({
					query,
					userId: toolContext?.userId ?? "",
					appName: toolContext?.invocationContext?.appName ?? "",
				});
				const hits = resp.memories.map((m) => ({
					source:
						typeof m.customMetadata?.source === "string"
							? m.customMetadata.source
							: "sqlite",
					timestamp: m.timestamp ?? "",
					text: extractText(m.content),
				}));
				return { count: hits.length, hits };
			},
		});

		const result: BaseTool[] = [readTool, searchTool];
		if (normalized !== "read-write" && normalized !== "write" && normalized !== "*") {
			return result;
		}

		const saveTool = new FunctionTool({
			name: "save_memory",
			description:
				"Persist a durable user preference or fact to workspace/MEMORY.md (and optionally SQLite archival memory). Synced automatically to the AI Git repo.",
			parameters: z.object({
				section: z
					.string()
					.optional()
					.describe("Optional Markdown section heading under MEMORY.md"),
				fact: z.string().describe("The durable fact or preference to persist"),
				archive: z
					.boolean()
					.optional()
					.describe("If true, store only in SQLite archival memory"),
			}),
			execute: ({ section, fact, archive }, toolContext?: ToolContext) => {
				if (!fact.trim()) {
					throw new Error("fact is required");
				}
				const appName = toolContext?.invocationContext?.appName ?? "";
				const userId = toolContext?.userId ?? "";

				if (archive) {
					const topic = section?.trim() || "general";
					const id = this.storeArchivalFact(appName, userId, topic, fact);
					return { status: "saved", target: `sqlite:${id}` };
				}
				this.appendCuratedMemory(section ?? "", fact);
				// Also index in SQLite so search_memory finds it consistently
				this.storeArchivalFact(appName, userId, section ?? "", fact);
				return { status: "saved", target: "workspace/MEMORY.md" };
			},
		});

		const dailyTool = new FunctionTool({
			name: "append_daily_note",
			description:
				"Append a timestamped log entry or decision to today's workspace/memory/YYYY-MM-DD.md note.",
			parameters: z.object({
				note: z.string().describe("Note text to append"),
			}),
			execute: ({ note }) => {
				if (!note.trim()) {
					throw new Error("note is required");
				}
				const rel = this.appendDailyNote(note);
				return { status: "appended", file: rel };
			},
		});

		result.push(saveTool, dailyTool);
		return result;
	}

	private searchMarkdownFiles(terms: string[]): MemoryEntry[] {
		const paths: string[] = [];
		const memMd = path.join(this.workspaceDir, "MEMORY.md");
		if (existsSync(memMd)) {
			paths.push(memMd);
		}
		const dayDir = path.join(this.workspaceDir, "memory");
		if (existsSync(dayDir)) {
			for (const name of readdirSync(dayDir)) {
				if (name.endsWith(".md")) {
					paths.push(path.join(dayDir, name));
				}
			}
		}

		const hits: MemoryEntry[] = [];
		for (const p of paths) {
			let raw: string;
			try {
				raw = readFileSync(p, "utf8");
			} catch {
				continue;
			}
			let ts = new Date().toISOString();
			try {
				ts = statSync(p).mtime.toISOString();
			} catch {
				// ignore
			}
			const rel = path.relative(this.workspaceDir, p);
			for (const line of raw.split("\n")) {
				const trimmed = line.trim();
				if (!trimmed || trimmed.startsWith("#")) continue;
				const lower = trimmed.toLowerCase();
				const matched = terms.length === 0 || terms.some((t) => lower.includes(t));
				if (matched) {
					hits.push({
						id: rel,
						author: "memory",
						timestamp: ts,
						content: {
							role: "model",
							parts: [{ text: `[${rel}] ${trimmed}` }],
						},
						customMetadata: { source: rel },
					});
					if (hits.length >= 25) {
						return hits;
					}
				}
			}
		}
		return hits;
	}
}

function extractText(c?: Content): string {
	if (!c?.parts) return "";
	return c.parts
		.map((p) => (typeof p?.text === "string" ? p.text.trim() : ""))
		.filter(Boolean)
		.join("\n");
}

function tokenize(q: string): string[] {
	const out: string[] = [];
	for (const word of q.toLowerCase().split(/\s+/)) {
		const w = word.replace(/^[.,?!:;"'()[\]{}]+|[.,?!:;"'()[\]{}]+$/g, "");
		if (w.length >= 2) {
			out.push(w);
		}
	}
	return out;
}

function newMemId(): string {
	return `mem_${crypto.randomBytes(8).toString("hex")}`;
}
