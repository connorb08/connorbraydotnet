import type { SecretsProvider } from "@agent-stack/secrets";
import { buildAgentAbility, type AgentGrantSummary } from "./ability";
import {
	McpResource,
	type AgentSpec,
	type ProvidersFile,
	type Resource,
	type SkillSpec,
	type WorkflowSpec,
	workflowPermissionsByAgent,
} from "@agent-stack/resources";
import { subject } from "@casl/ability";
import YAML from "yaml";

export interface CompiledPolicyResult {
	yaml: string;
	targetCount: number;
	ruleCount: number;
	agentSummaries: Array<{ agent: string; grants: AgentGrantSummary[]; denied: string[] }>;
}

/** Encodes a CEL string literal (JSON escaping is a valid subset of CEL string escapes). */
function celString(value: string): string {
	return JSON.stringify(value);
}

function celList(values: string[]): string {
	return `[${values.map(celString).join(", ")}]`;
}

function targetCel(name: string): string {
	return `mcp.tool.target == ${celString(name)}`;
}

function andAll(parts: Array<string | undefined>): string {
	return parts.filter((p): p is string => Boolean(p && p.trim())).join(" && ");
}

/**
 * Turns one agent grant into agentgateway `mcpAuthorization` allow rules.
 *
 * Every rule is `<caller token> && <target> && <tool filter> [&& (<cel>)]`:
 *   - explicit tool lists          -> `mcp.tool.name in [...]`
 *   - `tools: ["*"]` + deny_tools  -> `!(mcp.tool.name in [denied...])`
 *   - `tool_auth` overrides        -> the tool is only reachable through its dedicated
 *                                     credential target (`<res>-<profile>-<key>`)
 *   - `constraints.cel`            -> appended to every rule of the grant
 *   - `tool_constraints.<t>.cel`   -> appended to tool `t`'s own rule
 * Anything not matched by an allow rule is denied by agentgateway (fail closed).
 */
export function compileGrantRules(opts: {
	callerCel: string;
	resource: McpResource;
	grant: AgentGrantSummary;
	canInvoke: (toolName: string) => boolean;
}): string[] {
	const { callerCel, resource: res, grant, canInvoke } = opts;
	const rules: string[] = [];
	const role = grant.winningRole;
	const defaultTarget = res.gatewayTargetNameForRole(role);
	const toolTargets = res.getToolTargetOverrides(role);
	const { constraints, toolConstraints } = grant.constraints;
	const profileCel = constraints?.cel ? `(${constraints.cel})` : undefined;
	const toolCel = (t: string) =>
		toolConstraints[t]?.cel ? `(${toolConstraints[t].cel})` : undefined;

	// Tools that need a rule of their own: dedicated credential target or tool-level CEL.
	const special = new Set<string>([
		...Object.keys(toolTargets),
		...Object.keys(toolConstraints).filter((t) => toolConstraints[t].cel),
	]);

	const specialRule = (t: string) =>
		andAll([
			callerCel,
			targetCel(toolTargets[t] || defaultTarget),
			`mcp.tool.name == ${celString(t)}`,
			profileCel,
			toolCel(t),
		]);

	if (grant.tools.includes("*")) {
		const excluded = [...new Set([...grant.deniedTools, ...special])].toSorted();
		rules.push(
			andAll([
				callerCel,
				targetCel(defaultTarget),
				excluded.length > 0 ? `!(mcp.tool.name in ${celList(excluded)})` : undefined,
				profileCel,
			]),
		);
		for (const t of [...special].toSorted()) {
			if (canInvoke(t)) rules.push(specialRule(t));
		}
		return rules;
	}

	const permitted = grant.tools.filter(canInvoke);
	const grouped = permitted.filter((t) => !special.has(t));
	if (grouped.length > 0) {
		rules.push(
			andAll([
				callerCel,
				targetCel(defaultTarget),
				`mcp.tool.name in ${celList(grouped)}`,
				profileCel,
			]),
		);
	}
	for (const t of permitted.filter((name) => special.has(name))) {
		rules.push(specialRule(t));
	}
	return rules;
}

/**
 * Compiles a strict fail-closed agentgateway-config.yaml directly from:
 *   - Typed `McpResource` targets (with inbound Authorization header stripping / swap)
 *   - `@casl/ability` evaluated per-agent permissions (respecting explicit `cannot` denies)
 *   - Multi-LLM `providers.yaml`
 */
export function compileGatewayPolicy(opts: {
	registry: Map<string, Resource>;
	providers: ProvidersFile;
	agents: AgentSpec[];
	skills: Record<string, SkillSpec>;
	workflows: WorkflowSpec[];
	secrets: SecretsProvider;
	allowedCorsOrigins?: string[];
}): CompiledPolicyResult {
	const wfPermsForAgent = workflowPermissionsByAgent(opts.workflows, opts.skills);

	const celRules: string[] = [];
	const targetMap = new Map<
		string,
		{
			name: string;
			host: string;
			authHeader?: string;
			authPlaceholder?: string;
			stripInboundAuth: boolean;
		}
	>();
	const agentSummaries: CompiledPolicyResult["agentSummaries"] = [];

	for (const res of opts.registry.values()) {
		if (res instanceof McpResource) {
			for (const t of res.toGatewayTargets()) {
				targetMap.set(t.name, t);
			}
		}
	}

	for (const ag of opts.agents) {
		const agName = ag.name || "agent";
		const ctx = buildAgentAbility({
			agent: ag,
			skills: opts.skills,
			inheritedPermissions: wfPermsForAgent.get(agName) || [],
			registry: opts.registry,
			secrets: opts.secrets,
			strict: false,
		});
		agentSummaries.push({ agent: agName, grants: ctx.grants, denied: ctx.denied });

		const tokenEnv = (ag.mcp_token_env || "").trim();
		const tokenExpr = tokenEnv
			? `Bearer \${${tokenEnv}}`
			: `Bearer agent:${agName}:\${AGENT_TOKEN_SECRET}`;
		const callerCel = `"authorization" in request.headers && request.headers["authorization"] == ${celString(tokenExpr)}`;

		for (const grant of ctx.grants) {
			const res = opts.registry.get(grant.resourceId);
			if (!(res instanceof McpResource)) continue;
			if (!ctx.ability.can("invoke", grant.resourceId)) continue;

			for (const t of res.toGatewayTargets(grant.winningRole)) {
				targetMap.set(t.name, t);
			}
			celRules.push(
				...compileGrantRules({
					callerCel,
					resource: res,
					grant,
					canInvoke: (toolName) =>
						ctx.ability.can("invoke", subject(grant.resourceId, { tool: toolName })),
				}),
			);
		}
	}

	const targets = [...targetMap.values()]
		.toSorted((a, b) => a.name.localeCompare(b.name))
		.map((t) => {
			const mod: Record<string, unknown> = {};
			if (t.stripInboundAuth) mod.remove = ["authorization"];
			if (t.authHeader && t.authPlaceholder) {
				mod.set = { [t.authHeader]: t.authPlaceholder };
			}
			const target: {
				name: string;
				mcp: { host: string };
				policies?: { requestHeaderModifier: Record<string, unknown> };
			} = { name: t.name, mcp: { host: t.host } };
			if (Object.keys(mod).length > 0) target.policies = { requestHeaderModifier: mod };
			return target;
		});

	const corsOrigins = opts.allowedCorsOrigins || [
		"http://localhost:15000",
		"http://127.0.0.1:15000",
		"http://localhost:3005",
		"http://127.0.0.1:3005",
	];

	const llmModels = Object.entries(opts.providers.providers).map(([name, p]) => ({
		name: `${name}/*`,
		provider: name === "openrouter" ? "openrouter" : "openAI",
		params: {
			apiKey: `$${p.api_key_secret}`,
			...(name !== "openrouter" && p.base_url ? { baseUrl: p.base_url } : {}),
		},
		transformation: {
			model: `llmRequest.model.stripPrefix("${name}/")`,
		},
	}));

	const cfg = {
		config: { adminAddr: "0.0.0.0:15000" },
		llm: {
			port: 4000,
			policies: {
				cors: {
					allowOrigins: corsOrigins,
					allowMethods: ["GET", "POST", "OPTIONS"],
					allowHeaders: ["authorization", "content-type"],
					allowCredentials: true,
				},
			},
			models: llmModels,
		},
		mcp: {
			port: 3000,
			policies: {
				cors: {
					allowOrigins: corsOrigins,
					allowMethods: ["GET", "POST", "DELETE", "OPTIONS"],
					allowHeaders: [
						"authorization",
						"content-type",
						"mcp-protocol-version",
						"mcp-session-id",
						"cache-control",
					],
					exposeHeaders: ["Mcp-Session-Id"],
					allowCredentials: true,
				},
				mcpAuthorization: { rules: celRules },
			},
			targets,
		},
	};

	return {
		yaml: `# yaml-language-server: $schema=https://agentgateway.dev/schema/config\n${YAML.stringify(
			cfg,
			{ aliasDuplicateObjects: false, lineWidth: 0 },
		)}`,
		targetCount: targets.length,
		ruleCount: celRules.length,
		agentSummaries,
	};
}
