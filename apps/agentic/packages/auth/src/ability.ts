import type {
	AgentSpec,
	CaslAction,
	ResolvedConstraints,
	Resource,
	ResourceAuthStatus,
	SkillSpec,
} from "@agent-stack/resources";
import type { SecretsProvider } from "@agent-stack/secrets";
import {
	AbilityBuilder,
	createMongoAbility,
	subject,
	type ForcedSubject,
	type MongoAbility,
} from "@casl/ability";

export type AppSubject = string | (ForcedSubject<string> & { tool?: string });
export type AppAbility = MongoAbility<[CaslAction, AppSubject]>;

export interface AgentGrantSummary {
	resourceId: string;
	resourceKind: Resource["kind"];
	winningRole: string;
	actions: CaslAction[];
	/** Allowed tools (`["*"]` = every tool not listed in `deniedTools`). */
	tools: string[];
	/** Tools blocked inside this grant: profile `deny_tools` plus tools of `!<resource>:<profile>` denies. */
	deniedTools: string[];
	/** Effective argument / CEL checks of the winning profile (after inheritance). */
	constraints: ResolvedConstraints;
	authStatus: ResourceAuthStatus;
}

export interface AgentAbilityContext {
	agentName: string;
	ability: AppAbility;
	grants: AgentGrantSummary[];
	denied: string[];
}

export function parsePermissionEntry(raw: string): {
	deny: boolean;
	resource: string;
	role: string;
} {
	const trimmed = raw.trim();
	const deny = trimmed.startsWith("!");
	const clean = deny ? trimmed.slice(1).trim() : trimmed;
	const idx = clean.indexOf(":");
	if (idx <= 0 || idx === clean.length - 1) {
		throw new Error(
			`Invalid permission ${JSON.stringify(raw)} (expected '<resource>:<role>' or '!<resource>:<role>')`,
		);
	}
	const resource = clean.slice(0, idx).trim();
	const role = clean.slice(idx + 1).trim();
	if (!resource || !role) {
		throw new Error(
			`Invalid permission ${JSON.stringify(raw)} (expected '<resource>:<role>' or '!<resource>:<role>')`,
		);
	}
	return { deny, resource, role };
}

/**
 * Builds a strict CASL MongoAbility for an agent from:
 *   enclosing workflows + agent frontmatter + attached skills.
 *
 * Supports:
 *   - Role escalation (higher-priority role wins per resource)
 *   - Explicit CASL deny rules (`!<resource>:<role>`) overriding allows
 *   - Strict validation (throws on unknown resources or unknown roles)
 */
export function buildAgentAbility(opts: {
	agent: AgentSpec;
	skills: Record<string, SkillSpec>;
	inheritedPermissions?: string[];
	registry: Map<string, Resource>;
	secrets: SecretsProvider;
	strict?: boolean;
}): AgentAbilityContext {
	const agentName = opts.agent.name || "unnamed";
	const strict = opts.strict ?? true;
	const { can, cannot, build } = new AbilityBuilder<AppAbility>(createMongoAbility);

	const allPerms: string[] = [
		...(opts.inheritedPermissions || []),
		...(opts.agent.permissions || []),
	];
	for (const skName of opts.agent.skills || []) {
		const sk = opts.skills[skName];
		if (sk?.permissions) {
			allPerms.push(...sk.permissions);
		}
	}

	const grantsByResource = new Map<string, { res: Resource; roleNames: string[] }>();
	const deniesByResource = new Map<string, { res: Resource; roleNames: string[] }>();
	const denied: string[] = [];

	for (const raw of allPerms) {
		const { deny, resource, role } = parsePermissionEntry(raw);
		const res = opts.registry.get(resource);
		if (!res) {
			if (strict)
				throw new Error(`Unknown resource "${resource}" in permission "${raw}"`);
			continue;
		}
		if (!res.roles[role]) {
			if (strict) {
				throw new Error(
					`Unknown role "${role}" on resource "${resource}" in permission "${raw}"`,
				);
			}
			continue;
		}
		if (deny) {
			denied.push(`${resource}:${role}`);
			deniesByResource.set(resource, {
				res,
				roleNames: [...(deniesByResource.get(resource)?.roleNames || []), role],
			});
		} else {
			grantsByResource.set(resource, {
				res,
				roleNames: [...(grantsByResource.get(resource)?.roleNames || []), role],
			});
		}
	}

	const grants: AgentGrantSummary[] = [];

	// Tools removed by explicit `!<resource>:<profile>` entries (`*` = whole resource denied).
	const explicitlyDeniedTools = new Map<string, Set<string>>();
	for (const [resId, { res, roleNames }] of deniesByResource.entries()) {
		explicitlyDeniedTools.set(resId, new Set(res.resolveTools(roleNames)));
	}

	for (const [resId, { res, roleNames }] of [...grantsByResource.entries()].toSorted(
		(a, b) => a[0].localeCompare(b[0]),
	)) {
		const winning = res.resolveWinningRole(roleNames);
		if (!winning) continue;

		const actions = res.resolveActions(roleNames);
		const tools = res.resolveTools(roleNames);
		const deniedTools = new Set(res.resolveDenyTools(roleNames));
		for (const t of explicitlyDeniedTools.get(resId) || []) deniedTools.add(t);
		deniedTools.delete("*");

		for (const act of actions) {
			if (act === "invoke") {
				if (tools.includes("*")) {
					can("invoke", resId);
					if (deniedTools.size > 0) {
						cannot("invoke", resId, { tool: { $in: [...deniedTools] } });
					}
				} else if (tools.length > 0) {
					can("invoke", resId, { tool: { $in: tools } });
				}
			} else {
				can(act, resId);
			}
		}

		grants.push({
			resourceId: resId,
			resourceKind: res.kind,
			winningRole: winning.name,
			actions,
			tools,
			deniedTools: [...deniedTools].toSorted(),
			constraints: res.resolveConstraints(winning.name),
			authStatus: res.getAuthStatus(winning.name, opts.secrets),
		});
	}

	// Apply explicit CASL `cannot` rules after allows so denies always win
	for (const [resId, { res, roleNames }] of deniesByResource.entries()) {
		const actions = res.resolveActions(roleNames);
		const tools = res.resolveTools(roleNames);
		for (const act of actions) {
			if (act === "invoke" && !tools.includes("*")) {
				if (tools.length > 0) cannot("invoke", resId, { tool: { $in: tools } });
			} else {
				cannot(act, resId);
			}
		}
	}

	return {
		agentName,
		ability: build(),
		grants,
		denied,
	};
}

export function checkAgentPermission(
	ctx: AgentAbilityContext,
	action: CaslAction,
	resourceId: string,
	tool?: string,
): {
	allowed: boolean;
	winningRole?: string;
	authStatus?: ResourceAuthStatus;
	reason: string;
} {
	const target = tool ? subject(resourceId, { tool }) : resourceId;
	const allowed = ctx.ability.can(action, target);
	const grant = ctx.grants.find((g) => g.resourceId === resourceId);

	return {
		allowed,
		winningRole: grant?.winningRole,
		authStatus: grant?.authStatus,
		reason: allowed
			? `CASL ALLOW: ${ctx.agentName} holds ${resourceId}:${grant?.winningRole} (${action}${tool ? ` tool=${tool}` : ""})`
			: `CASL DENY: ${ctx.agentName} lacks ${action} on ${resourceId}${tool ? ` (tool=${tool})` : ""}`,
	};
}

/** Converts a CASL ability on a built-in resource ("memory" | "artifacts") into tool tier. */
export function builtinAccessLevelFromAbility(
	ability: AppAbility,
	resourceId: "memory" | "artifacts",
): "none" | "read-only" | "read-write" {
	if (ability.can("write", resourceId) || ability.can("manage", resourceId)) {
		return "read-write";
	}
	if (ability.can("read", resourceId)) {
		return "read-only";
	}
	return "none";
}

/** Resolves an agent's scoped Bearer token for agentgateway (matching compiled CEL rules). */
export function resolveAgentGatewayToken(
	spec: AgentSpec,
	secrets: SecretsProvider,
	agentTokenSecret: string,
): string {
	if (spec.mcp_token_env) {
		const tok = secrets.resolveSecret(spec.mcp_token_env);
		if (tok) return tok;
	}
	const name = spec.name || "agent";
	if (agentTokenSecret) {
		return `agent:${name}:${agentTokenSecret}`;
	}
	return `${name}-agent-token`;
}
