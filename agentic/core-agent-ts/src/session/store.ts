import type { Config } from "../config/config.ts";
import {
	BaseSessionService,
	InMemorySessionService,
	createSession,
	mergeStates,
	trimTempState,
	type AppendEventRequest,
	type CreateSessionRequest,
	type DeleteSessionRequest,
	type Event,
	type GetSessionRequest,
	type ListSessionsRequest,
	type ListSessionsResponse,
	type Session,
} from "@google/adk";
import { Database } from "bun:sqlite";
import crypto from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";

/**
 * Lightweight SQLite-backed ADK SessionService powered by Bun's built-in
 * `bun:sqlite` (zero native/CGO build dependencies).
 */
export class SqliteSessionService extends BaseSessionService {
	private readonly db: Database;

	constructor(dbPath: string) {
		super();
		this.db = new Database(dbPath, { create: true });
		this.db.exec("PRAGMA busy_timeout = 5000;");
		this.db.exec("PRAGMA journal_mode = WAL;");
		this.db.exec(`
      CREATE TABLE IF NOT EXISTS adk_sessions (
        app_name TEXT NOT NULL,
        user_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        state_json TEXT NOT NULL DEFAULT '{}',
        last_update_time INTEGER NOT NULL,
        PRIMARY KEY (app_name, user_id, session_id)
      );
      CREATE TABLE IF NOT EXISTS adk_session_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        app_name TEXT NOT NULL,
        user_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        event_id TEXT NOT NULL,
        timestamp INTEGER NOT NULL,
        event_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_adk_session_events_lookup
        ON adk_session_events (app_name, user_id, session_id, id);
      CREATE TABLE IF NOT EXISTS adk_app_states (
        app_name TEXT PRIMARY KEY,
        state_json TEXT NOT NULL DEFAULT '{}'
      );
      CREATE TABLE IF NOT EXISTS adk_user_states (
        app_name TEXT NOT NULL,
        user_id TEXT NOT NULL,
        state_json TEXT NOT NULL DEFAULT '{}',
        PRIMARY KEY (app_name, user_id)
      );
    `);
	}

	close(): void {
		this.db.close();
	}

	override async createSession({
		appName,
		userId,
		state,
		sessionId,
	}: CreateSessionRequest): Promise<Session> {
		const id = sessionId?.trim() || crypto.randomUUID();
		const filteredState = state ? trimTempState(state) : {};
		const now = Date.now();

		this.db
			.query(
				`INSERT OR REPLACE INTO adk_sessions (app_name, user_id, session_id, state_json, last_update_time)
         VALUES (?, ?, ?, ?, ?)`,
			)
			.run(appName, userId, id, JSON.stringify(filteredState), now);

		const appState = this.loadAppState(appName);
		const userState = this.loadUserState(appName, userId);

		return createSession({
			id,
			appName,
			userId,
			state: mergeStates(appState, userState, filteredState),
			events: [],
			lastUpdateTime: now,
		});
	}

	override async getSession({
		appName,
		userId,
		sessionId,
		config,
	}: GetSessionRequest): Promise<Session | undefined> {
		const row = this.db
			.query<{ state_json: string; last_update_time: number }, [string, string, string]>(
				`SELECT state_json, last_update_time FROM adk_sessions
         WHERE app_name = ? AND user_id = ? AND session_id = ?`,
			)
			.get(appName, userId, sessionId);

		if (!row) {
			return undefined;
		}

		const eventRows = this.db
			.query<{ event_json: string }, [string, string, string]>(
				`SELECT event_json FROM adk_session_events
         WHERE app_name = ? AND user_id = ? AND session_id = ?
         ORDER BY id ASC`,
			)
			.all(appName, userId, sessionId);

		let events: Event[] = eventRows.map(
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- rows are Events this service serialized in appendEvent.
			(r) => JSON.parse(r.event_json) as Event,
		);
		if (config?.numRecentEvents) {
			events = events.slice(-config.numRecentEvents);
		}
		const afterTimestamp = config?.afterTimestamp;
		if (afterTimestamp) {
			events = events.filter((e) => e.timestamp >= afterTimestamp);
		}

		const sessionState = safeParseJson(row.state_json);
		const appState = this.loadAppState(appName);
		const userState = this.loadUserState(appName, userId);

		return createSession({
			id: sessionId,
			appName,
			userId,
			state: mergeStates(appState, userState, sessionState),
			events,
			lastUpdateTime: row.last_update_time,
		});
	}

	override async listSessions({
		appName,
		userId,
		limit,
		offset,
		page,
		order,
	}: ListSessionsRequest): Promise<ListSessionsResponse> {
		const orderClause =
			order === "asc"
				? "ORDER BY last_update_time ASC"
				: "ORDER BY last_update_time DESC";
		const rows = userId
			? this.db
					.query<SessionListRow, [string, string]>(
						`SELECT app_name, user_id, session_id, last_update_time FROM adk_sessions
               WHERE app_name = ? AND user_id = ? ${orderClause}`,
					)
					.all(appName, userId)
			: this.db
					.query<SessionListRow, [string]>(
						`SELECT app_name, user_id, session_id, last_update_time FROM adk_sessions
               WHERE app_name = ? ${orderClause}`,
					)
					.all(appName);

		const totalItems = rows.length;
		const effectiveLimit = limit && limit > 0 ? limit : totalItems;
		const effectivePage = page && page > 0 ? page : 1;
		const startIdx =
			page && page > 0 ? (effectivePage - 1) * effectiveLimit : (offset ?? 0);
		const sliced =
			limit && limit > 0 ? rows.slice(startIdx, startIdx + limit) : rows.slice(startIdx);

		const sessions = sliced.map((r) =>
			createSession({
				id: r.session_id,
				appName: r.app_name,
				userId: r.user_id,
				state: {},
				events: [],
				lastUpdateTime: r.last_update_time,
			}),
		);

		const totalPages =
			totalItems === 0
				? 0
				: effectiveLimit > 0
					? Math.ceil(totalItems / effectiveLimit)
					: 1;
		return {
			sessions,
			page: effectivePage,
			limit: effectiveLimit,
			totalItems,
			totalPages,
		};
	}

	override async deleteSession({
		appName,
		userId,
		sessionId,
	}: DeleteSessionRequest): Promise<void> {
		this.db
			.query(
				`DELETE FROM adk_session_events WHERE app_name = ? AND user_id = ? AND session_id = ?`,
			)
			.run(appName, userId, sessionId);
		this.db
			.query(
				`DELETE FROM adk_sessions WHERE app_name = ? AND user_id = ? AND session_id = ?`,
			)
			.run(appName, userId, sessionId);
	}

	override async appendEvent(req: AppendEventRequest): Promise<Event> {
		const event = await super.appendEvent(req);
		if (event.partial) {
			return event;
		}

		const { session } = req;
		const now = Date.now();
		session.lastUpdateTime = now;

		// Persist state deltas across app / user / session scopes
		const delta = event.actions?.stateDelta;
		if (delta && Object.keys(delta).length > 0) {
			const appState = this.loadAppState(session.appName);
			const userState = this.loadUserState(session.appName, session.userId);
			let appDirty = false;
			let userDirty = false;

			for (const [k, v] of Object.entries(delta)) {
				if (k.startsWith("temp:")) continue;
				if (k.startsWith("app:")) {
					appState[k.slice("app:".length)] = v;
					appDirty = true;
				} else if (k.startsWith("user:")) {
					userState[k.slice("user:".length)] = v;
					userDirty = true;
				}
			}

			if (appDirty) {
				this.db
					.query(
						`INSERT OR REPLACE INTO adk_app_states (app_name, state_json) VALUES (?, ?)`,
					)
					.run(session.appName, JSON.stringify(appState));
			}
			if (userDirty) {
				this.db
					.query(
						`INSERT OR REPLACE INTO adk_user_states (app_name, user_id, state_json) VALUES (?, ?, ?)`,
					)
					.run(session.appName, session.userId, JSON.stringify(userState));
			}
		}

		const persistedSessionState = trimTempState(session.state ?? {});
		this.db
			.query(
				`UPDATE adk_sessions SET state_json = ?, last_update_time = ?
         WHERE app_name = ? AND user_id = ? AND session_id = ?`,
			)
			.run(
				JSON.stringify(persistedSessionState),
				now,
				session.appName,
				session.userId,
				session.id,
			);

		this.db
			.query(
				`INSERT INTO adk_session_events (app_name, user_id, session_id, event_id, timestamp, event_json)
         VALUES (?, ?, ?, ?, ?, ?)`,
			)
			.run(
				session.appName,
				session.userId,
				session.id,
				event.id,
				event.timestamp ?? now,
				JSON.stringify(event),
			);

		return event;
	}

	private loadAppState(appName: string): Record<string, unknown> {
		const row = this.db
			.query<{ state_json: string }, [string]>(
				`SELECT state_json FROM adk_app_states WHERE app_name = ?`,
			)
			.get(appName);
		return row ? safeParseJson(row.state_json) : {};
	}

	private loadUserState(appName: string, userId: string): Record<string, unknown> {
		const row = this.db
			.query<{ state_json: string }, [string, string]>(
				`SELECT state_json FROM adk_user_states WHERE app_name = ? AND user_id = ?`,
			)
			.get(appName, userId);
		return row ? safeParseJson(row.state_json) : {};
	}
}

interface SessionListRow {
	app_name: string;
	user_id: string;
	session_id: string;
	last_update_time: number;
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

function safeParseJson(raw: string): Record<string, unknown> {
	try {
		const parsed: unknown = JSON.parse(raw);
		return isObject(parsed) ? parsed : {};
	} catch {
		return {};
	}
}

/**
 * Creates an ADK BaseSessionService backed by Bun's built-in SQLite with
 * automatic fallback to InMemorySessionService when SESSION_BACKEND=memory
 * or SQLite cannot open.
 */
export function createSessionService(cfg: Config): {
	service: BaseSessionService;
	backendName: string;
} {
	if (cfg.sessionBackend === "memory" || !cfg.sessionDbPath) {
		console.log("[session] Using in-memory session service");
		return { service: new InMemorySessionService(), backendName: "memory" };
	}

	try {
		mkdirSync(path.dirname(cfg.sessionDbPath), { recursive: true });
		const svc = new SqliteSessionService(cfg.sessionDbPath);
		console.log(`[session] Using SQLite session service at ${cfg.sessionDbPath}`);
		return { service: svc, backendName: "sqlite" };
	} catch (err) {
		console.warn(
			`[session] WARN: failed to initialize sqlite session service (${err instanceof Error ? err.message : String(err)}); falling back to in-memory sessions`,
		);
		return { service: new InMemorySessionService(), backendName: "memory-fallback" };
	}
}
