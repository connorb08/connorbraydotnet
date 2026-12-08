import type { ProfileSpec, ResourceFile, ResourceSpec } from "./workspace-types";
import {
	BuiltinResource,
	CustomResource,
	parseResourceAuth,
	resolveKeySpecToAuth,
	type CaslAction,
	type ProfileConstraints,
	type Resource,
	type ResourceAuth,
	type ResourceRoleDefinition,
	type ToolAuthOverride,
	type ToolConstraint,
} from "./base";
import { McpResource } from "./mcp-resource";
import fs from "node:fs";
import YAML from "yaml";

export const BUILTIN_RESOURCE_SPECS: Record<string, ResourceSpec> = {
	memory: {
		type: "builtin",
		description: "Hybrid MEMORY.md + SQLite archival memory (non-removable built-in)",
		roles: {
			read: { priority: 10, tools: ["read_memory", "search_memory"] },
			write: {
				priority: 20,
				inherits: ["read"],
				tools: ["save_memory", "append_daily_note"],
			},
		},
	},
	artifacts: {
		type: "builtin",
		description:
			"Direct download + Cloudflare R2 Space artifact storage (non-removable built-in)",
		roles: {
			read: { priority: 10, tools: ["list_artifacts"] },
			write: { priority: 20, inherits: ["read"], tools: ["save_artifact"] },
		},
	},
};

/** Tool names allowed in tools / deny_tools / tool_auth / tool_constraints (MCP-safe, CEL-safe). */
const TOOL_NAME_RE = /^[A-Za-z0-9_.\-/]+$/;

/**
 * Specs come from user-authored YAML, so list entries / priorities may be non-string /
 * non-number scalars at runtime (e.g. `tools: [123]`, `priority: "5"`) despite the declared types.
 */
function yamlScalarToTrimmedString(value: unknown): string {
	return String(value).trim();
}

function yamlScalarToNumber(value: unknown): number {
	return Number(value);
}

function inferActions(roleName: string, kind: string): CaslAction[] {
	const lower = roleName.toLowerCase();
	if (lower === "admin" || lower === "manage") return ["manage"];
	if (lower === "write")
		return kind === "mcp" ? ["read", "write", "invoke"] : ["read", "write"];
	if (lower === "delete") return ["delete"];
	return kind === "mcp" ? ["read", "invoke"] : ["read"];
}

function normalizeConstraint(raw?: ToolConstraint): ToolConstraint | undefined {
	if (!raw) return undefined;
	const out: ToolConstraint = {};
	if (raw.allowed_args && Object.keys(raw.allowed_args).length > 0) {
		out.allowed_args = structuredClone(raw.allowed_args);
	}
	if (raw.denied_args && Object.keys(raw.denied_args).length > 0) {
		out.denied_args = structuredClone(raw.denied_args);
	}
	if (typeof raw.cel === "string" && raw.cel.trim()) {
		out.cel = raw.cel.trim();
	}
	return Object.keys(out).length > 0 ? out : undefined;
}

function resolveKeyMap(
	resourceId: string,
	spec: ResourceSpec,
): Record<string, ResourceAuth> {
	const keys: Record<string, ResourceAuth> = {};
	for (const [keyName, keySpec] of Object.entries(spec.keys || {})) {
		const cleanName = keyName.trim();
		if (!cleanName) {
			throw new Error(`Empty key name on resource "${resourceId}"`);
		}
		keys[cleanName] = resolveKeySpecToAuth(keySpec || {}, cleanName);
	}
	return keys;
}

function resolveKeyReference(
	resourceId: string,
	contextLabel: string,
	ref: ToolAuthOverride,
	keys: Record<string, ResourceAuth>,
): ResourceAuth {
	if (typeof ref === "string") {
		const clean = ref.trim();
		if (keys[clean]) return keys[clean];
		if (clean === "none") return { type: "none", keyName: "none" };
		const available = Object.keys(keys);
		throw new Error(
			`Unknown key "${clean}" referenced by ${contextLabel} on resource "${resourceId}" ` +
				`(defined keys: ${available.length > 0 ? available.join(", ") : "none"})`,
		);
	}
	return resolveKeySpecToAuth(ref);
}

function resolveProfileSpecs(spec: ResourceSpec): Record<string, ProfileSpec> {
	return {
		...spec.roles,
		...spec.profiles,
	};
}

function buildRoleDefs(
	resourceId: string,
	spec: ResourceSpec,
	kind: string,
	keys: Record<string, ResourceAuth>,
): Record<string, ResourceRoleDefinition> {
	const profileSpecs = resolveProfileSpecs(spec);
	const resourceToolAuth: Record<string, ResourceAuth> = {};
	for (const [toolName, override] of Object.entries(spec.tool_auth || {})) {
		const cleanTool = toolName.trim();
		if (!cleanTool) continue;
		resourceToolAuth[cleanTool] = resolveKeyReference(
			resourceId,
			`tool_auth.${cleanTool}`,
			override,
			keys,
		);
	}

	const out: Record<string, ResourceRoleDefinition> = {};
	const explicitAuth = new Set<string>();

	for (const [roleName, rs] of Object.entries(profileSpecs)) {
		const hasLegacyAuth = rs.auth_value !== undefined || rs.auth_header !== undefined;
		let auth: ResourceAuth = { type: "none" };

		if (rs.key !== undefined) {
			explicitAuth.add(roleName);
			auth = resolveKeyReference(resourceId, `profile "${roleName}"`, rs.key, keys);
		} else if (hasLegacyAuth) {
			explicitAuth.add(roleName);
			auth = parseResourceAuth(rs.auth_header, rs.auth_value);
		}

		const toolAuth: Record<string, ResourceAuth> = { ...resourceToolAuth };
		for (const [toolName, override] of Object.entries(rs.tool_auth || {})) {
			const cleanTool = toolName.trim();
			if (!cleanTool) continue;
			toolAuth[cleanTool] = resolveKeyReference(
				resourceId,
				`profile "${roleName}" tool_auth.${cleanTool}`,
				override,
				keys,
			);
		}

		const constraints: ProfileConstraints | undefined = normalizeConstraint(
			rs.constraints,
		);
		const toolConstraints: Record<string, ToolConstraint> = {};
		for (const [toolName, tc] of Object.entries(rs.tool_constraints || {})) {
			const cleanTool = toolName.trim();
			const norm = normalizeConstraint(tc);
			if (cleanTool && norm) {
				toolConstraints[cleanTool] = norm;
			}
		}

		// Least-privilege default: omitting `tools` yields `[]` (no tools allowed).
		const tools = Array.isArray(rs.tools)
			? rs.tools.map(yamlScalarToTrimmedString).filter(Boolean)
			: [];
		const denyTools = Array.isArray(rs.deny_tools)
			? rs.deny_tools.map(yamlScalarToTrimmedString).filter(Boolean)
			: [];

		out[roleName] = {
			name: roleName,
			priority: yamlScalarToNumber(rs.priority ?? 10),
			inherits: Array.isArray(rs.inherits)
				? rs.inherits.map(yamlScalarToTrimmedString).filter(Boolean)
				: [],
			actions:
				Array.isArray(rs.actions) && rs.actions.length > 0
					? rs.actions
					: inferActions(roleName, kind),
			tools,
			denyTools,
			toolAuth,
			...(constraints ? { constraints } : {}),
			toolConstraints,
			auth,
		};
	}

	// Strict validation: unknown parents and malformed tool names fail loudly at load time.
	for (const role of Object.values(out)) {
		for (const parent of role.inherits) {
			if (!out[parent]) {
				throw new Error(
					`Profile "${role.name}" on resource "${resourceId}" inherits unknown profile "${parent}"`,
				);
			}
		}
		const toolRefs = [
			...role.tools.map((t) => ["tools", t] as const),
			...(role.denyTools || []).map((t) => ["deny_tools", t] as const),
			...Object.keys(role.toolAuth || {}).map((t) => ["tool_auth", t] as const),
			...Object.keys(role.toolConstraints || {}).map(
				(t) => ["tool_constraints", t] as const,
			),
		];
		for (const [field, tool] of toolRefs) {
			if (tool !== "*" && !TOOL_NAME_RE.test(tool)) {
				throw new Error(
					`Invalid tool name ${JSON.stringify(tool)} in ${field} of profile "${role.name}" on resource "${resourceId}"`,
				);
			}
		}
	}

	// If a child profile inherits from parent profile(s) without declaring its own key/auth,
	// inherit the highest-priority parent credential so `inherits: [read]` works cleanly.
	const resolveInheritedAuth = (
		roleName: string,
		visited = new Set<string>(),
	): ResourceAuth => {
		if (visited.has(roleName)) return { type: "none" };
		visited.add(roleName);
		const role = out[roleName];
		if (!role) return { type: "none" };
		if (explicitAuth.has(roleName) || role.auth.type !== "none") return role.auth;

		const parents = [...role.inherits]
			.map((p) => out[p])
			.filter(Boolean)
			.toSorted((a, b) => b.priority - a.priority || b.name.localeCompare(a.name));

		for (const parent of parents) {
			const candidate = resolveInheritedAuth(parent.name, new Set(visited));
			if (candidate.type !== "none") return candidate;
		}
		return { type: "none" };
	};

	for (const roleName of Object.keys(out)) {
		if (!explicitAuth.has(roleName)) {
			out[roleName].auth = resolveInheritedAuth(roleName);
		}
	}

	return out;
}

export function loadResourceSpecs(filePath: string): Record<string, ResourceSpec> {
	const merged: Record<string, ResourceSpec> = structuredClone(BUILTIN_RESOURCE_SPECS);
	if (!filePath || !fs.existsSync(filePath)) return merged;

	const parsed =
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- YAML boundary: resources.yaml is user-authored; specs are normalized/validated when the registry is built.
		(YAML.parse(fs.readFileSync(filePath, "utf8")) as ResourceFile | null) || {};
	for (const [name, rawSpec] of Object.entries(parsed.resources || {})) {
		if (BUILTIN_RESOURCE_SPECS[name]) continue;
		const hasProfiles = rawSpec.profiles && Object.keys(rawSpec.profiles).length > 0;
		const hasRoles = rawSpec.roles && Object.keys(rawSpec.roles).length > 0;

		merged[name] = {
			type: rawSpec.type || "mcp",
			...(rawSpec.url ? { url: rawSpec.url } : {}),
			...(rawSpec.description ? { description: rawSpec.description } : {}),
			...(rawSpec.keys ? { keys: rawSpec.keys } : {}),
			...(rawSpec.tool_auth ? { tool_auth: rawSpec.tool_auth } : {}),
			...(hasProfiles ? { profiles: rawSpec.profiles } : {}),
			...(hasRoles ? { roles: rawSpec.roles } : {}),
			...(!hasProfiles && !hasRoles
				? { profiles: { read: { priority: 10, tools: [] } } }
				: {}),
		};
	}
	return merged;
}

export function buildResourceRegistryFromSpecs(
	specs: Record<string, ResourceSpec>,
): Map<string, Resource> {
	const map = new Map<string, Resource>();

	for (const [id, spec] of Object.entries(specs)) {
		const kind = spec.type || "mcp";
		const keys = resolveKeyMap(id, spec);
		const roles = buildRoleDefs(id, spec, kind, keys);

		if (kind === "builtin") {
			map.set(id, new BuiltinResource(id, spec.description || "", roles, keys));
		} else if (kind === "mcp" && spec.url) {
			map.set(
				id,
				new McpResource({
					id,
					url: spec.url,
					description: spec.description,
					keys,
					roles,
				}),
			);
		} else {
			map.set(
				id,
				new CustomResource({
					id,
					kind: kind === "bucket" ? "bucket" : "custom",
					endpoint: spec.url,
					description: spec.description,
					keys,
					roles,
				}),
			);
		}
	}
	return map;
}

export function loadResourceRegistry(filePath: string): Map<string, Resource> {
	return buildResourceRegistryFromSpecs(loadResourceSpecs(filePath));
}
