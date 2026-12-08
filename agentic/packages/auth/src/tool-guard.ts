import type { AgentAbilityContext, AgentGrantSummary } from "./ability";
import {
	McpResource,
	type ConstraintScalar,
	type Resource,
	type ResolvedConstraints,
	type ToolConstraint,
} from "@agent-stack/resources";
import { subject } from "@casl/ability";

export interface ToolGuardDecision {
	allowed: boolean;
	/** Resolved `<resource>` and upstream tool name when the gateway tool name matched a grant. */
	resourceId?: string;
	tool?: string;
	reason: string;
}

function isScalar(v: unknown): v is ConstraintScalar {
	return typeof v === "string" || typeof v === "number" || typeof v === "boolean";
}

function scalarIn(value: ConstraintScalar, list: ConstraintScalar[]): boolean {
	return list.some((candidate) => String(candidate) === String(value));
}

/**
 * Checks one constraint block against call arguments.
 *
 * - `allowed_args.<arg>`: the value must be one of the listed scalars. When `requirePresence`
 *   is set (tool-level constraints) a missing argument is a violation; profile-wide constraints
 *   only apply to tools that actually receive the argument.
 * - `denied_args.<arg>`: the value (or any element, for arrays) must not be listed.
 *   Non-scalar values never satisfy `allowed_args` (fail closed).
 */
export function checkConstraint(
	constraint: ToolConstraint | undefined,
	args: Record<string, unknown>,
	requirePresence: boolean,
): string | null {
	if (!constraint) return null;

	for (const [arg, allowed] of Object.entries(constraint.allowed_args || {})) {
		const present =
			Object.prototype.hasOwnProperty.call(args, arg) && args[arg] !== undefined;
		if (!present) {
			if (requirePresence)
				return `argument "${arg}" is required (allowed: ${allowed.join(", ")})`;
			continue;
		}
		const value = args[arg];
		if (!isScalar(value) || !scalarIn(value, allowed)) {
			return `argument "${arg}"=${JSON.stringify(value)} is not in allowed values [${allowed.join(", ")}]`;
		}
	}

	for (const [arg, denied] of Object.entries(constraint.denied_args || {})) {
		if (!Object.prototype.hasOwnProperty.call(args, arg)) continue;
		const value = args[arg];
		const values = Array.isArray(value) ? value : [value];
		for (const v of values) {
			if (isScalar(v) && scalarIn(v, denied)) {
				return `argument "${arg}"=${JSON.stringify(v)} is denied`;
			}
		}
	}
	return null;
}

/** Applies a grant's profile-wide and tool-specific argument constraints (both must pass). */
export function checkToolArgs(
	constraints: ResolvedConstraints,
	tool: string,
	args: Record<string, unknown>,
): string | null {
	return (
		checkConstraint(constraints.constraints, args, false) ??
		checkConstraint(constraints.toolConstraints[tool], args, true)
	);
}

/**
 * Builds a pre-call guard for MCP tools exposed through agentgateway (`<target>_<tool>`).
 *
 * agentgateway enforces tool allowlists / deny lists / CEL; tool *arguments* are not visible to
 * `mcpAuthorization`, so `allowed_args` / `denied_args` are enforced here, fail-closed, before
 * the call leaves the agent. Tool names that match no granted target are passed through
 * (they are not gateway tools of a granted resource, e.g. built-in function tools).
 */
export function createToolGuard(
	ctx: AgentAbilityContext,
	registry: Map<string, Resource>,
): (gatewayToolName: string, args: Record<string, unknown>) => ToolGuardDecision {
	const prefixes: Array<{
		prefix: string;
		resourceId: string;
		grant: AgentGrantSummary;
	}> = [];
	for (const grant of ctx.grants) {
		const res = registry.get(grant.resourceId);
		if (!(res instanceof McpResource)) continue;
		for (const t of res.toGatewayTargets(grant.winningRole)) {
			prefixes.push({ prefix: `${t.name}_`, resourceId: grant.resourceId, grant });
		}
	}
	// Longest prefix first so `list-write-admin_` wins over `list-write_`.
	prefixes.sort((a, b) => b.prefix.length - a.prefix.length);

	return (gatewayToolName, args) => {
		const match = prefixes.find((p) => gatewayToolName.startsWith(p.prefix));
		if (!match) {
			return { allowed: true, reason: `not a gateway tool of a granted resource` };
		}
		const tool = gatewayToolName.slice(match.prefix.length);
		const { grant } = match;

		if (!ctx.ability.can("invoke", subject(match.resourceId, { tool }))) {
			return {
				allowed: false,
				resourceId: match.resourceId,
				tool,
				reason: `DENY: ${ctx.agentName} may not invoke ${match.resourceId}/${tool}`,
			};
		}
		const violation = checkToolArgs(grant.constraints, tool, args || {});
		if (violation) {
			return {
				allowed: false,
				resourceId: match.resourceId,
				tool,
				reason: `DENY: ${match.resourceId}:${grant.winningRole} constraint on ${tool}: ${violation}`,
			};
		}
		return {
			allowed: true,
			resourceId: match.resourceId,
			tool,
			reason: `ALLOW: ${match.resourceId}:${grant.winningRole} ${tool}`,
		};
	};
}
