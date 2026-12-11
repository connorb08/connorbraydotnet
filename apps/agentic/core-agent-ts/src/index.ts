import { ArtifactStore } from "./artifacts/store.ts";
import { loadConfig } from "./config/config.ts";
import { HybridMemoryStore } from "./memory/store.ts";
import { startServer } from "./server/server.ts";
import { createSessionService, SqliteSessionService } from "./session/store.ts";
import { WorkspaceLoader } from "./workspace/loader.ts";

async function main() {
	const cfg = loadConfig();
	console.log(
		`[core-agent-ts] Starting ADK Web UI workspace (provider=${cfg.llmProvider}, model=${cfg.llmModel}, workspace=${cfg.workspaceDir}, gateway=${cfg.mcpGatewayUrl})`,
	);

	// 1. Initialize ADK session service (Bun SQLite with in-memory fallback)
	const { service: sessionSvc, backendName } = createSessionService(cfg);
	console.log(`[core-agent-ts] Session backend: ${backendName}`);

	// 2. Initialize hybrid memory (MEMORY.md + SQLite archival memory)
	const memStore = new HybridMemoryStore(cfg);

	// 3. Initialize artifacts service (direct API download + Cloudflare R2 Space)
	const artStore = new ArtifactStore(cfg);

	// 4. Load declarative Markdown agents, skills, permissions, and workflows (hot-reloads on edit)
	const wsLoader = new WorkspaceLoader(cfg, memStore, artStore);

	// 5. Launch Bun HTTP server exposing ADK REST API + Web UI
	const port = Number.parseInt(cfg.port, 10) || 8080;
	const server = startServer({
		loader: wsLoader,
		sessionService: sessionSvc,
		memoryService: memStore,
		artifactService: artStore,
		host: cfg.host,
		port,
	});

	console.log(
		`[core-agent-ts] Listening on http://${server.hostname}:${server.port} (Web UI: /ui/, API: /api/list-apps)`,
	);

	const shutdown = async (signal: string) => {
		console.log(`[core-agent-ts] Received ${signal}, shutting down...`);
		void server.stop();
		await wsLoader.close();
		memStore.close();
		if (sessionSvc instanceof SqliteSessionService) {
			sessionSvc.close();
		}
		process.exit(0);
	};

	process.on("SIGINT", () => void shutdown("SIGINT"));
	process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
	console.error(`[core-agent-ts] Fatal error:`, err);
	process.exit(1);
});
