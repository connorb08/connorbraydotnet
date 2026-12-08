import type {
	CaslAction,
	ProfileConstraints,
	ResourceKeySpec,
	ResourceKind,
	ToolAuthOverride,
	ToolConstraint,
} from "./base";
import YAML from "yaml";

/**
 * Declarative permission profile on a resource (`profiles.<name>` or legacy `roles.<name>`).
 *
 * Least-privilege by default:
 *   - Omitting `tools` grants NO tools (`[]`); wildcard `["*"]` must be explicit.
 *   - `deny_tools` always removes/blocks listed tools (even with `tools: ["*"]` or `inherits`).
 *   - `tool_auth` overrides the upstream credential for specific tools.
 *   - `constraints` / `tool_constraints` enforce argument and CEL checks.
 */
export interface ProfileSpec {
	priority?: number;
	inherits?: string[];
	/** Named key from `resource.keys` (or an inline key spec). */
	key?: string | ResourceKeySpec;
	/** Backwards-compatible raw header auth syntax. */
	auth_header?: string;
	auth_value?: string;
	/** Optional explicit CASL action list (inferred from profile name when omitted). */
	actions?: CaslAction[];
	/** Allowed tools (`[]` when omitted; set `["*"]` explicitly for wildcard access). */
	tools?: string[];
	/** Explicitly denied tools overriding `tools: ["*"]` and inherited tools. */
	deny_tools?: string[];
	/** Per-tool credential overrides (`<toolName>: "<keyName>" | { type, secret, ... }`). */
	tool_auth?: Record<string, ToolAuthOverride>;
	/** Profile-wide argument / raw CEL constraints. */
	constraints?: ProfileConstraints;
	/** Per-tool argument / raw CEL constraints. */
	tool_constraints?: Record<string, ToolConstraint>;
}

/** Backwards-compatible alias for `ProfileSpec`. */
export type RoleSpec = ProfileSpec;

export interface ResourceSpec {
	type?: ResourceKind;
	url?: string;
	description?: string;
	/** Named credentials / API keys shared by profiles and `tool_auth` on this resource. */
	keys?: Record<string, ResourceKeySpec>;
	/** Resource-wide per-tool credential overrides (can be refined per profile). */
	tool_auth?: Record<string, ToolAuthOverride>;
	/** Named access profiles (preferred standard field). */
	profiles?: Record<string, ProfileSpec>;
	/** Backwards-compatible alias for `profiles`. */
	roles?: Record<string, RoleSpec>;
}

export interface ResourceFile {
	resources?: Record<string, ResourceSpec>;
}

export interface ProviderSpec {
	type: "openai" | "gemini";
	base_url: string;
	api_key_secret: string;
	default_model: string;
	description?: string;
}

export interface ProvidersFile {
	default_provider: string;
	providers: Record<string, ProviderSpec>;
}

export interface ResolvedModel {
	providerName: string;
	providerType: "openai" | "gemini";
	baseURL: string;
	apiKey: string;
	modelName: string;
}

export interface AgentSpec {
	name?: string;
	default?: boolean;
	description?: string;
	provider?: string;
	model?: string;
	mcp_url?: string;
	mcp_token_env?: string;
	skills?: string[];
	sub_agents?: string[];
	permissions?: string[]; // "<resource>:<profile>" or explicit deny "!<resource>:<profile>"
	include_memory?: boolean;
	body: string;
}

export interface SkillSpec {
	name?: string;
	description?: string;
	provider?: string;
	model?: string;
	permissions?: string[];
	body: string;
}

/**
 * One step of a workflow. In Markdown frontmatter a step is either a bare agent/workflow
 * name (`- todo_agent`) or an object with step-scoped settings:
 *
 *   steps:
 *     - agent: todo_agent
 *       notes: |
 *         Only fetch tasks due within 7 days.
 *       permissions: ["!todo:write"]   # extra grants / explicit denies for this step only
 *       skills: [vikunja-triage]       # extra skills for this step only
 *
 * Step settings apply only while the agent runs as this step (for a nested workflow step,
 * to every agent inside it); the agent's own definition is unchanged elsewhere.
 */
export interface WorkflowStep {
	agent: string;
	/** Step-specific runbook appended to this step's agent instructions. */
	notes: string;
	/** Extra `<resource>:<profile>` grants or `!<resource>:<profile>` denies for this step. */
	permissions: string[];
	/** Extra skills (instructions + permissions) added to this step's agent. */
	skills: string[];
}

/** Raw step entry as written in frontmatter. */
export type WorkflowStepRef =
	| string
	| { agent?: unknown; notes?: unknown; permissions?: unknown; skills?: unknown };

function cleanStringList(v: unknown): string[] {
	if (!Array.isArray(v)) return [];
	return [...new Set(v.map((x) => String(x).trim()).filter(Boolean))];
}

export function emptyWorkflowStep(agent: string): WorkflowStep {
	return { agent, notes: "", permissions: [], skills: [] };
}

/** True when a step carries any step-scoped settings beyond its agent name. */
export function hasStepOverrides(step: WorkflowStep): boolean {
	return (
		Boolean(step.notes.trim()) || step.permissions.length > 0 || step.skills.length > 0
	);
}

/** Normalizes raw frontmatter `steps` (strings and/or step objects). */
export function normalizeWorkflowSteps(raw: unknown): WorkflowStep[] {
	if (!Array.isArray(raw)) return [];
	const items: unknown[] = raw;
	const out: WorkflowStep[] = [];
	for (const item of items) {
		if (typeof item === "string") {
			const agent = item.trim();
			if (agent) out.push(emptyWorkflowStep(agent));
		} else if (item && typeof item === "object") {
			const obj: Exclude<WorkflowStepRef, string> = item;
			const agent = typeof obj.agent === "string" ? obj.agent.trim() : "";
			if (!agent) continue;
			out.push({
				agent,
				notes: typeof obj.notes === "string" ? obj.notes.trim() : "",
				permissions: cleanStringList(obj.permissions),
				skills: cleanStringList(obj.skills),
			});
		}
	}
	return out;
}

/** Agent/workflow names referenced by raw or normalized `steps`, in order. */
export function workflowStepNames(raw: unknown): string[] {
	return normalizeWorkflowSteps(raw).map((s) => s.agent);
}

/** Canonical frontmatter form: bare name when a step has no overrides, an object otherwise. */
export function serializeWorkflowSteps(steps: WorkflowStep[]): WorkflowStepRef[] {
	// Re-normalize so partially-shaped steps (e.g. from JSON API clients) serialize safely.
	return normalizeWorkflowSteps(steps).map((s) => {
		const agent = s.agent.trim();
		if (!hasStepOverrides(s)) return agent;
		const out: Record<string, unknown> = { agent };
		if (s.notes.trim()) out.notes = s.notes.trim();
		if (s.permissions.length > 0) out.permissions = s.permissions;
		if (s.skills.length > 0) out.skills = s.skills;
		return out;
	});
}

/** True for a grant entry (`res:profile`), false for an explicit deny (`!res:profile`). */
function isGrant(permission: string): boolean {
	return !permission.trim().startsWith("!");
}

/**
 * Permissions each agent inherits from the workflows that use it, for gateway policy.
 * The gateway sees one token per agent, so it gets the union of every context the agent
 * runs in: workflow-wide permissions, plus step-level grants and step-skill grants.
 * Step-level denies (`!res:profile`) are left out here because they apply to one step
 * only; core-agent enforces them on that step.
 */
export function workflowPermissionsByAgent(
	workflows: WorkflowSpec[],
	skills: Record<string, SkillSpec>,
): Map<string, string[]> {
	const byAgent = new Map<string, string[]>();
	const add = (agent: string, perms: string[]) => {
		if (perms.length === 0) return;
		byAgent.set(agent, [...(byAgent.get(agent) || []), ...perms]);
	};
	for (const wf of workflows) {
		for (const step of normalizeWorkflowSteps(wf.steps)) {
			add(step.agent, wf.permissions ?? []);
			add(step.agent, step.permissions.filter(isGrant));
			for (const sk of step.skills) {
				add(step.agent, (skills[sk]?.permissions ?? []).filter(isGrant));
			}
		}
	}
	return byAgent;
}

export interface WorkflowSpec {
	name?: string;
	default?: boolean;
	type?: string; // sequential | parallel | loop
	description?: string;
	provider?: string;
	model?: string;
	steps?: WorkflowStepRef[];
	max_iterations?: number;
	permissions?: string[];
	body: string;
}

export function parseFrontmatter<
	T extends Record<string, unknown> = Record<string, unknown>,
>(raw: string): { frontmatter: Partial<T>; body: string } {
	const norm = raw.replace(/\r\n/g, "\n");
	const trimmed = norm.trim();
	if (!trimmed.startsWith("---\n")) {
		return { frontmatter: {}, body: trimmed };
	}
	const endIdx = trimmed.indexOf("\n---", 4);
	if (endIdx < 0) {
		throw new Error("unterminated YAML frontmatter");
	}
	const fmText = trimmed.slice(4, endIdx);
	const body = trimmed.slice(endIdx + 4).trim();
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- YAML boundary: frontmatter shape is the caller-declared T; fields are validated by consumers.
	const parsed = (YAML.parse(fmText) as Partial<T>) || {};
	return { frontmatter: parsed, body };
}
