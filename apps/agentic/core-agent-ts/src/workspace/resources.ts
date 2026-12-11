import type { AgentSpec, ResolvedGrant, SkillSpec } from "./types.ts";
import {
	buildAgentAbility,
	builtinAccessLevelFromAbility,
	type AgentAbilityContext,
} from "@agent-stack/auth";
import {
	BUILTIN_RESOURCE_SPECS,
	buildResourceRegistryFromSpecs,
	loadResourceRegistry,
	loadResourceSpecs,
	type Resource,
	type ResourceSpec,
} from "@agent-stack/resources";
import { EnvSecretsProvider, type SecretsProvider } from "@agent-stack/secrets";

export { buildAgentAbility, builtinAccessLevelFromAbility, loadResourceRegistry };

export function builtinResources(): Record<string, ResourceSpec> {
	return structuredClone(BUILTIN_RESOURCE_SPECS);
}

/**
 * Loads raw ResourceSpecs from a resources.yaml file path while guaranteeing
 * built-in `memory` and `artifacts` can never be overwritten or removed.
 */
export function loadResources(filePath: string): Record<string, ResourceSpec> {
	return loadResourceSpecs(filePath);
}

/**
 * Resolves effective resource grants using the shared CASL ability engine
 * (supporting role priority escalation, tool inheritance, and `!resource:role` denies).
 */
export function resolveResourceGrants(
	agent: AgentSpec,
	skills: Record<string, SkillSpec>,
	inherited: string[],
	registrySpecs: Record<string, ResourceSpec>,
	secrets: SecretsProvider = new EnvSecretsProvider(),
): Record<string, ResolvedGrant> {
	const typedRegistry = buildResourceRegistryFromSpecs(registrySpecs);
	const ctx: AgentAbilityContext = buildAgentAbility({
		agent,
		skills,
		inheritedPermissions: inherited,
		registry: typedRegistry,
		secrets,
		strict: true,
	});

	const grants: Record<string, ResolvedGrant> = {};
	for (const g of ctx.grants) {
		const res = typedRegistry.get(g.resourceId);
		const roleDef = res?.roles[g.winningRole];
		grants[g.resourceId] = {
			resource: g.resourceId,
			role: g.winningRole,
			type: g.resourceKind,
			priority: roleDef?.priority ?? 0,
			tools: g.tools,
		};
	}
	return grants;
}

/**
 * Maps a resolved grant for a built-in resource ("memory" or "artifacts") to
 * "read-write" | "read-only" | "none".
 */
export function builtinAccessLevel(
	grants: Record<string, ResolvedGrant>,
	resource: string,
): "read-write" | "read-only" | "none" {
	const g = grants[resource];
	if (!g) return "none";
	if (g.role === "write" || g.role === "admin" || g.priority >= 20) {
		return "read-write";
	}
	return "read-only";
}

export type TypedResourceRegistry = Map<string, Resource>;
