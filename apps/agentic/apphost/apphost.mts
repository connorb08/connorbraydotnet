/**
 * Local development AppHost for the agent stack: `aspire run` (or `make dev`).
 *
 * Runs the same four services as the Kubernetes deployment, as host processes
 * with hot reload, on the same ports `make ui` port-forwards:
 *
 *   list-mcp      :3002   plugins/list-mcp     (bun --watch)
 *   agentgateway  :3000   MCP proxy             (native binary, see ../mise.toml)
 *                 :4000   LLM proxy
 *                 :15000  admin UI (/ui)
 *   core-agent    :8080   core-agent-ts        (bun --watch, ADK UI at /ui/)
 *   web           :3005   web                  (react-router dev, Vite HMR)
 *
 * Nothing runs in a container, so it also works in a devcontainer that talks to
 * the host's Docker daemon (containers there could not reach these processes).
 *
 * Secrets come from the shell environment, then ../.env, then the same
 * defaults `make up` uses. They are passed to services as secret parameters, so
 * the dashboard masks them.
 *
 * gateway/agentgateway-config.yaml is the template shared with Kubernetes: at
 * startup this file recompiles it from workspace/ (like `make sync`), fills in
 * its ${SECRET} placeholders (like the render-config init container), points
 * the in-cluster MCP hosts at 127.0.0.1, and writes the result to
 * ../.aspire-local/. It re-renders whenever the template changes, and
 * agentgateway hot-reloads it.
 *
 * Local state (sessions, artifacts, list data, secrets vault) lives in
 * ../.aspire-local/ (gitignored). Agents and the web UI edit ../workspace/
 * directly, so workspace changes show up in git.
 */
import { createBuilder, refExpr } from "./.aspire/modules/aspire.mjs";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

const stackDir = path.resolve(import.meta.dirname, "..");
const stateDir = path.join(stackDir, ".aspire-local");
const workspaceDir = path.join(stackDir, "workspace");
const gatewayTemplate = path.join(stackDir, "gateway", "agentgateway-config.yaml");
const gatewayConfig = path.join(stateDir, "agentgateway-config.yaml");

// Same ports as the Kubernetes Services. The gateway config, its CORS origins,
// and the agent token rules all assume them, so the endpoints are not proxied.
const PORTS = {
	listMcp: 3002,
	mcp: 3000,
	llm: 4000,
	gatewayAdmin: 15000,
	coreAgent: 8080,
	web: 3005,
};

// ---------------------------------------------------------------------------
// Configuration: shell env > ../.env > `make up` defaults
// ---------------------------------------------------------------------------

const dotenvPath = path.join(stackDir, ".env");
const dotenv: Record<string, string | undefined> = fs.existsSync(dotenvPath)
	? parseEnv(fs.readFileSync(dotenvPath, "utf8"))
	: {};

const DEFAULTS: Record<string, string> = {
	LLM_PROVIDER: "openai",
	LLM_BASE_URL: "https://openrouter.ai/api/v1",
	LLM_MODEL: "openai/gpt-4o-mini",
	LLM_API_KEY: "replace-with-your-llm-api-key",
	OLLAMA_API_KEY: "ollama",
	TODO_AGENT_TOKEN: "todo-agent-token",
	AGENT_TOKEN_SECRET: "local-dev-agent-token-salt-change-me",
	VAULT_MASTER_KEY: "local-dev-vault-master-key-change-me",
	TODO_API_KEY: "tk_replace-with-your-vikunja-mcp-token",
	LIST_READ_KEY: "list-read-secret",
	LIST_WRITE_KEY: "list-write-secret",
	SPACE_REGION: "auto",
	SPACE_AUTO_UPLOAD: "false",
};

function setting(name: string): string | undefined {
	for (const value of [process.env[name], dotenv[name]]) {
		if (value !== undefined && value.trim() !== "") return value;
	}
	// Kubernetes feeds agentgateway's OPENROUTER_API_KEY from LLM_API_KEY.
	if (name === "OPENROUTER_API_KEY") return setting("LLM_API_KEY");
	return DEFAULTS[name];
}

/** Settings passed through as plain (non-secret) environment variables. */
const LLM_SETTINGS = ["LLM_PROVIDER", "LLM_BASE_URL", "LLM_MODEL"];
const OPTIONAL_SETTINGS = [
	"ENABLE_BUILTIN_MEMORY_TOOLS",
	"ENABLE_BUILTIN_ARTIFACT_TOOLS",
	"SPACE_ENDPOINT",
	"SPACE_BUCKET",
	"SPACE_REGION",
	"SPACE_PUBLIC_URL",
	"SPACE_AUTO_UPLOAD",
	"TELEGRAM_ALLOWED_SENDERS",
	"SMS_ALLOWED_SENDERS",
];

// ---------------------------------------------------------------------------
// agentgateway config: compile policy, render placeholders, watch for changes
// ---------------------------------------------------------------------------

fs.mkdirSync(path.join(stateDir, "artifacts"), { recursive: true });
fs.mkdirSync(path.join(stateDir, "list-mcp"), { recursive: true });

function compilePolicy(): void {
	const env = { ...process.env };
	for (const name of LLM_SETTINGS) env[name] = setting(name);
	const result = spawnSync("bun", ["run", "scripts/compile-gateway-policy.ts"], {
		cwd: stackDir,
		env,
		stdio: "inherit",
	});
	if (result.status !== 0) {
		console.warn(
			"[apphost] compile-policy failed; using gateway/agentgateway-config.yaml as committed",
		);
	}
}

function renderGatewayConfig(): void {
	const missing = new Set<string>();
	const rendered = fs
		.readFileSync(gatewayTemplate, "utf8")
		.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (placeholder, name: string) => {
			const value = setting(name);
			if (value === undefined) {
				missing.add(name);
				return placeholder;
			}
			return value;
		})
		// MCP targets that run in-cluster (list-mcp) run on this machine here.
		.replace(
			/http:\/\/[a-z0-9-]+\.agent-stack\.svc\.cluster\.local:(\d+)/g,
			"http://127.0.0.1:$1",
		);
	fs.writeFileSync(gatewayConfig, rendered, { mode: 0o600 });
	if (missing.size > 0) {
		console.warn(
			`[apphost] agentgateway config has unset placeholders: ${[...missing].join(", ")}`,
		);
	}
	console.log(`[apphost] rendered ${path.relative(stackDir, gatewayConfig)}`);
}

compilePolicy();
renderGatewayConfig();
fs.watchFile(gatewayTemplate, { interval: 1000 }, (curr, prev) => {
	if (curr.mtimeMs !== prev.mtimeMs) renderGatewayConfig();
});

const agentgatewayBin = setting("AGENTGATEWAY_BIN") ?? "agentgateway";
if (!path.isAbsolute(agentgatewayBin) && !onPath(agentgatewayBin)) {
	console.warn(
		`[apphost] '${agentgatewayBin}' is not on PATH. Run \`mise install\` in agentic/ or set AGENTGATEWAY_BIN.`,
	);
}

function onPath(command: string): boolean {
	return (process.env.PATH ?? "")
		.split(path.delimiter)
		.some((dir) => dir && fs.existsSync(path.join(dir, command)));
}

// ---------------------------------------------------------------------------
// App model
// ---------------------------------------------------------------------------

const builder = await createBuilder();

const secrets = new Map<string, Awaited<ReturnType<typeof builder.addParameter>>>();
/** A secret parameter holding the setting's value, or undefined when it is unset. */
async function secret(name: string) {
	const value = setting(name);
	if (value === undefined) return undefined;
	let param = secrets.get(name);
	if (!param) {
		param = await builder.addParameter(name.toLowerCase().replaceAll("_", "-"), {
			value,
			secret: true,
		});
		secrets.set(name, param);
	}
	return param;
}

// The SDK's withEnvironment accepts strings, parameters, endpoints, and
// expressions; unset values are skipped.
type Executable = Awaited<ReturnType<typeof builder.addExecutable>>;
type EnvValue = Parameters<Executable["withEnvironment"]>[1];

// These helpers await in a loop on purpose: each call is an RPC to the AppHost
// that mutates the same resource (or the builder), so they stay in order.
/* oxlint-disable no-await-in-loop */
async function withEnv(
	resource: Executable,
	vars: Record<string, EnvValue | undefined>,
): Promise<void> {
	for (const [name, value] of Object.entries(vars)) {
		if (value !== undefined) await resource.withEnvironment(name, value);
	}
}
async function withSecrets(
	resource: Executable,
	names: string[],
	{ emptyIfUnset = false }: { emptyIfUnset?: boolean } = {},
): Promise<void> {
	const vars: Record<string, EnvValue | undefined> = {};
	for (const name of names) {
		vars[name] = (await secret(name)) ?? (emptyIfUnset ? "" : undefined);
	}
	await withEnv(resource, vars);
}
/* oxlint-enable no-await-in-loop */
const plain = (names: string[]) =>
	Object.fromEntries(names.map((name) => [name, setting(name)]));

// list-mcp: stateful test MCP server, reached only through agentgateway.
const listMcp = await builder.addExecutable(
	"list-mcp",
	"bun",
	path.join(stackDir, "plugins/list-mcp"),
	["--watch", "src/index.ts"],
);
await listMcp.withHttpEndpoint({ port: PORTS.listMcp, env: "PORT", isProxied: false });
await withEnv(listMcp, { DATA_FILE: path.join(stateDir, "list-mcp", "list.json") });
await withSecrets(listMcp, ["LIST_READ_KEY", "LIST_WRITE_KEY"]);

// agentgateway: MCP + LLM proxy with the compiled CEL rules.
const gateway = await builder.addExecutable("agentgateway", agentgatewayBin, stackDir, [
	"-f",
	gatewayConfig,
]);
await gateway.withHttpEndpoint({ name: "mcp", port: PORTS.mcp, isProxied: false });
await gateway.withHttpEndpoint({ name: "llm", port: PORTS.llm, isProxied: false });
await gateway.withHttpEndpoint({
	name: "admin",
	port: PORTS.gatewayAdmin,
	isProxied: false,
});
await withEnv(gateway, { ADMIN_ADDR: `127.0.0.1:${PORTS.gatewayAdmin}` });
// agentgateway resolves `apiKey: $NAME` from its environment and refuses to start
// if one is missing, so unset keys are passed empty (as the optional Secret refs are in k8s).
await withSecrets(
	gateway,
	["OPENROUTER_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY", "OLLAMA_API_KEY"],
	{
		emptyIfUnset: true,
	},
);
await gateway.waitFor(listMcp);

// core-agent: ADK runtime that loads workspace/ and calls MCP only via agentgateway.
const coreAgent = await builder.addExecutable(
	"core-agent",
	"bun",
	path.join(stackDir, "core-agent-ts"),
	["--watch", "run", "src/index.ts"],
);
await coreAgent.withHttpEndpoint({
	port: PORTS.coreAgent,
	env: "PORT",
	isProxied: false,
});
await withEnv(coreAgent, {
	WORKSPACE_DIR: workspaceDir,
	MCP_GATEWAY_URL: refExpr`${await gateway.getEndpoint("mcp")}/mcp`,
	SESSION_BACKEND: "sqlite",
	SESSION_DB_PATH: path.join(stateDir, "sessions.db"),
	ARTIFACTS_DIR: path.join(stateDir, "artifacts"),
	HTTP_TIMEOUT_SECONDS: "90",
	...plain(LLM_SETTINGS),
	...plain(OPTIONAL_SETTINGS),
});
// Same secrets as the core-agent-secrets + space-secrets mounts in Kubernetes.
// Never TODO_API_KEY or the list keys: only agentgateway holds upstream credentials.
await withSecrets(coreAgent, [
	"LLM_API_KEY",
	"OPENROUTER_API_KEY",
	"OPENAI_API_KEY",
	"GEMINI_API_KEY",
	"OLLAMA_API_KEY",
	"TODO_AGENT_TOKEN",
	"AGENT_TOKEN_SECRET",
	"TELEGRAM_BOT_TOKEN",
	"SPACE_ACCESS_KEY_ID",
	"SPACE_SECRET_ACCESS_KEY",
]);
await coreAgent.waitFor(gateway);

// web: React Router control plane (workspace editor, secrets vault, chat).
const web = await builder.addExecutable("web", "bun", path.join(stackDir, "web"), [
	"run",
	"dev",
]);
await web.withHttpEndpoint({ port: PORTS.web, isProxied: false });
await withEnv(web, {
	WORKSPACE_DIR: workspaceDir,
	VAULT_PATH: path.join(stateDir, "secrets.enc.json"),
	ADK_API_URL: await coreAgent.getEndpoint("http"),
	...plain(LLM_SETTINGS),
});
await withSecrets(web, ["VAULT_MASTER_KEY", "LLM_API_KEY"]);
await web.waitFor(coreAgent);

await builder.build().run();
fs.unwatchFile(gatewayTemplate);
