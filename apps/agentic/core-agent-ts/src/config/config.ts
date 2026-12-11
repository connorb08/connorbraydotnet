export interface Config {
	port: string;
	host: string;
	workspaceDir: string;

	// Upstream LLM configuration (OpenRouter, OpenAI, Gemini, or local Ollama)
	llmProvider: string; // "openai" (default, OpenAI-compatible) or "gemini" (native)
	llmBaseUrl: string;
	llmApiKey: string;
	llmModel: string;

	// Default agentgateway MCP endpoint & optional token derivation salt
	mcpGatewayUrl: string;
	agentTokenSecret: string;

	// ADK session & archival memory persistence ("sqlite" or "memory")
	sessionBackend: string;
	sessionDbPath: string;

	// Artifacts local storage & optional Cloudflare R2 / S3-compatible "Space"
	artifactsDir: string;
	spaceEndpoint: string;
	spaceBucket: string;
	spaceRegion: string;
	spaceAccessKeyId: string;
	spaceSecretAccessKey: string;
	spacePublicUrl: string;
	spaceAutoUpload: boolean;

	httpTimeoutMs: number;
}

export function loadConfig(
	env: Record<string, string | undefined> = process.env,
): Config {
	const timeoutSec = envInt(env, "HTTP_TIMEOUT_SECONDS", 90);
	return {
		port: envOrDefault(env, "PORT", "8080"),
		host: envOrDefault(env, "HOST", "0.0.0.0"),
		workspaceDir: envOrDefault(env, "WORKSPACE_DIR", "/workspace"),

		llmProvider: envOrDefault(env, "LLM_PROVIDER", "openai").toLowerCase(),
		llmBaseUrl: trimTrailingSlashes(
			envOrDefault(env, "LLM_BASE_URL", "https://openrouter.ai/api/v1"),
		),
		llmApiKey: env.LLM_API_KEY ?? "",
		llmModel: envOrDefault(env, "LLM_MODEL", "openai/gpt-4o-mini"),

		mcpGatewayUrl: envOrDefault(env, "MCP_GATEWAY_URL", "http://agentgateway:3000/mcp"),
		agentTokenSecret: env.AGENT_TOKEN_SECRET ?? "",

		sessionBackend: envOrDefault(env, "SESSION_BACKEND", "sqlite").toLowerCase(),
		sessionDbPath: envOrDefault(env, "SESSION_DB_PATH", "/data/sessions.db"),

		artifactsDir: envOrDefault(env, "ARTIFACTS_DIR", "/data/artifacts"),
		spaceEndpoint: trimTrailingSlashes(env.SPACE_ENDPOINT ?? ""),
		spaceBucket: (env.SPACE_BUCKET ?? "").trim(),
		spaceRegion: envOrDefault(env, "SPACE_REGION", "auto"),
		spaceAccessKeyId: (env.SPACE_ACCESS_KEY_ID ?? "").trim(),
		spaceSecretAccessKey: (env.SPACE_SECRET_ACCESS_KEY ?? "").trim(),
		spacePublicUrl: trimTrailingSlashes(env.SPACE_PUBLIC_URL ?? ""),
		spaceAutoUpload: (env.SPACE_AUTO_UPLOAD ?? "").trim().toLowerCase() === "true",

		httpTimeoutMs: timeoutSec * 1000,
	};
}

function envOrDefault(
	env: Record<string, string | undefined>,
	key: string,
	fallback: string,
): string {
	const v = (env[key] ?? "").trim();
	return v !== "" ? v : fallback;
}

function envInt(
	env: Record<string, string | undefined>,
	key: string,
	fallback: number,
): number {
	const v = (env[key] ?? "").trim();
	if (!v) return fallback;
	const n = Number.parseInt(v, 10);
	if (!Number.isFinite(n) || n <= 0) return fallback;
	return n;
}

function trimTrailingSlashes(value: string): string {
	return value.replace(/\/+$/, "");
}
