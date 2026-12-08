import type { SecretsProvider, SecretStatus } from "@agent-stack/secrets";

export type ResourceKind = "builtin" | "mcp" | "bucket" | "custom";
export type CaslAction = "read" | "write" | "invoke" | "delete" | "manage";

export type KeyAuthType = "bearer" | "header" | "basic" | "none";

/**
 * Declarative named API key / credential definition on a resource (`keys:`)
 * or inline on a profile (`key:`) / per-tool override (`tool_auth:`).
 */
export interface ResourceKeySpec {
	/** Scheme: `bearer` (default when `secret` is set) | `header` | `basic` | `none`. */
	type?: KeyAuthType;
	/** Secret key in Vault / environment (e.g. `LIST_READ_KEY` or `${LIST_READ_KEY}`). */
	secret?: string;
	/** HTTP header name (defaults to `Authorization` for bearer/basic). */
	header?: string;
	/** Optional header value prefix for `type: "header"` (e.g. `"ApiKey "`). */
	prefix?: string;
	/** Username for `type: "basic"`. */
	username?: string;
	/** Optional human-readable description of this key's scope. */
	description?: string;
}

export type ToolAuthOverride = string | ResourceKeySpec;

export type ConstraintScalar = string | number | boolean;

/**
 * Argument and raw CEL constraints applicable to an entire profile (`constraints`)
 * or a specific tool (`tool_constraints.<toolName>`).
 */
export interface ToolConstraint {
	/** Each specified argument must match one of the listed scalar values. */
	allowed_args?: Record<string, ConstraintScalar[]>;
	/** Each specified argument must not match any of the listed scalar values. */
	denied_args?: Record<string, ConstraintScalar[]>;
	/** Additional raw agentgateway CEL boolean expression appended as `&& (<cel>)`. */
	cel?: string;
}

export type ProfileConstraints = ToolConstraint;

/**
 * Typed authentication scheme referencing a key in the Secrets Vault
 * (never storing plaintext credentials in resource definitions).
 */
export type ResourceAuth =
	| { type: "none"; keyName?: string }
	| { type: "bearer_secret"; secretRef: string; headerName?: string; keyName?: string }
	| {
			type: "header_secret";
			secretRef: string;
			headerName: string;
			prefix?: string;
			keyName?: string;
	  }
	| { type: "basic_secret"; username: string; secretRef: string; keyName?: string };

export interface ResourceRoleDefinition {
	name: string;
	priority: number;
	inherits: string[];
	actions: CaslAction[];
	/** Explicit tool allowlist (`[]` by default; wildcard `["*"]` must be explicit). */
	tools: string[];
	/** Explicit tool denylist overriding `tools: ["*"]` and inherited tools. */
	denyTools?: string[];
	/** Per-tool credential overrides (`<toolName> -> ResourceAuth`). */
	toolAuth?: Record<string, ResourceAuth>;
	/** Profile-wide argument / CEL constraints. */
	constraints?: ProfileConstraints;
	/** Per-tool argument / CEL constraints. */
	toolConstraints?: Record<string, ToolConstraint>;
	auth: ResourceAuth;
}

export type ResourceProfileDefinition = ResourceRoleDefinition;

export interface GatewayTargetSpec {
	name: string;
	host: string;
	authHeader?: string;
	authPlaceholder?: string;
	stripInboundAuth: boolean;
}

/**
 * Effective argument / CEL checks for a profile after inheritance.
 * A child profile's `constraints` replaces its parents'; `tool_constraints`
 * merge per tool, with the child's entry for a tool replacing the parent's.
 */
export interface ResolvedConstraints {
	constraints?: ToolConstraint;
	toolConstraints: Record<string, ToolConstraint>;
}

export interface ResourceAuthStatus {
	authType: ResourceAuth["type"];
	keyName?: string;
	secretRef?: string;
	configured: boolean;
	source: SecretStatus["source"] | "none";
}

/**
 * Core Resource abstraction implemented by BuiltinResource, McpResource,
 * and CustomResource (buckets, external HTTP APIs, webhooks, etc.).
 */
export interface Resource {
	readonly id: string;
	readonly kind: ResourceKind;
	readonly description: string;
	readonly locked: boolean;
	readonly keys: Record<string, ResourceAuth>;
	readonly roles: Record<string, ResourceRoleDefinition>;
	readonly profiles: Record<string, ResourceProfileDefinition>;

	resolveWinningRole(roleNames: string[]): ResourceRoleDefinition | null;
	resolveWinningProfile(profileNames: string[]): ResourceProfileDefinition | null;
	resolveActions(roleNames: string[]): CaslAction[];
	resolveTools(roleNames: string[]): string[];
	resolveDenyTools(roleNames: string[]): string[];
	resolveToolAuth(roleName: string, toolName: string): ResourceAuth;
	resolveToolAuthMap(roleName: string): Record<string, ResourceAuth>;
	resolveConstraints(roleName: string): ResolvedConstraints;
	resolveAuthHeaders(
		roleName: string,
		secrets: SecretsProvider,
		toolName?: string,
	): Record<string, string>;
	getAuthStatus(
		roleName: string,
		secrets: SecretsProvider,
		toolName?: string,
	): ResourceAuthStatus;
	toGatewayTargets?(roleName?: string): GatewayTargetSpec[];
}

export function authHeadersFromResourceAuth(
	auth: ResourceAuth,
	secrets: SecretsProvider,
): Record<string, string> {
	if (auth.type === "none") return {};
	const secret = secrets.resolveSecret(auth.secretRef);
	if (!secret) return {};

	if (auth.type === "bearer_secret") {
		return { [auth.headerName || "Authorization"]: `Bearer ${secret}` };
	}
	if (auth.type === "header_secret") {
		return { [auth.headerName]: `${auth.prefix || ""}${secret}` };
	}
	if (auth.type === "basic_secret") {
		const b64 = Buffer.from(`${auth.username}:${secret}`, "utf8").toString("base64");
		return { Authorization: `Basic ${b64}` };
	}
	return {};
}

export function authStatusFromResourceAuth(
	auth: ResourceAuth,
	secrets: SecretsProvider,
): ResourceAuthStatus {
	if (auth.type === "none") {
		return {
			authType: "none",
			...(auth.keyName ? { keyName: auth.keyName } : {}),
			configured: true,
			source: "none",
		};
	}
	const status = secrets.getSecretStatus(auth.secretRef);
	return {
		authType: auth.type,
		...(auth.keyName ? { keyName: auth.keyName } : {}),
		secretRef: auth.secretRef,
		configured: status.configured,
		source: status.source,
	};
}

export abstract class BaseResource implements Resource {
	readonly id: string;
	abstract readonly kind: ResourceKind;
	readonly description: string;
	readonly locked: boolean;
	readonly keys: Record<string, ResourceAuth>;
	readonly roles: Record<string, ResourceRoleDefinition>;
	readonly profiles: Record<string, ResourceProfileDefinition>;

	constructor(opts: {
		id: string;
		description?: string;
		locked?: boolean;
		keys?: Record<string, ResourceAuth>;
		roles: Record<string, ResourceRoleDefinition>;
	}) {
		this.id = opts.id;
		this.description = opts.description || "";
		this.locked = Boolean(opts.locked);
		this.keys = opts.keys || {};
		this.roles = opts.roles;
		this.profiles = opts.roles;
	}

	resolveWinningRole(roleNames: string[]): ResourceRoleDefinition | null {
		const valid = roleNames.map((rn) => this.roles[rn]).filter(Boolean);
		if (valid.length === 0) return null;
		return valid.reduce((best, cur) =>
			cur.priority > best.priority ||
			(cur.priority === best.priority && cur.name > best.name)
				? cur
				: best,
		);
	}

	resolveWinningProfile(profileNames: string[]): ResourceProfileDefinition | null {
		return this.resolveWinningRole(profileNames);
	}

	resolveActions(roleNames: string[]): CaslAction[] {
		const out = new Set<CaslAction>();
		const visited = new Set<string>();
		const visit = (rn: string) => {
			if (visited.has(rn)) return;
			visited.add(rn);
			const role = this.roles[rn];
			if (!role) return;
			for (const act of role.actions) out.add(act);
			for (const parent of role.inherits) visit(parent);
		};
		for (const rn of roleNames) visit(rn);
		return [...out];
	}

	private collectRoleDenyTools(
		roleName: string,
		visited = new Set<string>(),
	): Set<string> {
		if (visited.has(roleName)) return new Set();
		visited.add(roleName);
		const role = this.roles[roleName];
		if (!role) return new Set();

		const denied = new Set<string>();
		for (const parent of role.inherits) {
			for (const dt of this.collectRoleDenyTools(parent, new Set(visited))) {
				denied.add(dt);
			}
		}
		// Any specific non-wildcard tool explicitly added on the child profile lifts an inherited deny
		for (const t of role.tools) {
			if (t !== "*") denied.delete(t);
		}
		// Explicit deny_tools on this profile always take precedence
		for (const dt of role.denyTools || []) {
			denied.add(dt);
		}
		return denied;
	}

	resolveDenyTools(roleNames: string[]): string[] {
		const winning = this.resolveWinningRole(roleNames);
		if (!winning) return [];
		return [...this.collectRoleDenyTools(winning.name)].toSorted();
	}

	resolveTools(roleNames: string[]): string[] {
		const out = new Set<string>();
		const visited = new Set<string>();
		const visit = (rn: string) => {
			if (visited.has(rn)) return;
			visited.add(rn);
			const role = this.roles[rn];
			if (!role) return;
			for (const t of role.tools) out.add(t);
			for (const parent of role.inherits) visit(parent);
		};
		for (const rn of roleNames) visit(rn);

		const denySet = new Set(this.resolveDenyTools(roleNames));
		if (denySet.has("*")) return [];
		for (const dt of denySet) {
			out.delete(dt);
		}
		return [...out].toSorted();
	}

	resolveToolAuthMap(
		roleName: string,
		visited = new Set<string>(),
	): Record<string, ResourceAuth> {
		if (visited.has(roleName)) return {};
		visited.add(roleName);
		const role = this.roles[roleName];
		if (!role) return {};

		const merged: Record<string, ResourceAuth> = {};
		const parents = [...role.inherits]
			.map((p) => this.roles[p])
			.filter(Boolean)
			.toSorted((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));

		for (const parent of parents) {
			Object.assign(merged, this.resolveToolAuthMap(parent.name, new Set(visited)));
		}
		if (role.toolAuth) {
			Object.assign(merged, role.toolAuth);
		}
		return merged;
	}

	resolveConstraints(roleName: string, visited = new Set<string>()): ResolvedConstraints {
		if (visited.has(roleName)) return { toolConstraints: {} };
		visited.add(roleName);
		const role = this.roles[roleName];
		if (!role) return { toolConstraints: {} };

		let constraints: ToolConstraint | undefined;
		const toolConstraints: Record<string, ToolConstraint> = {};
		const parents = [...role.inherits]
			.map((p) => this.roles[p])
			.filter(Boolean)
			.toSorted((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));
		for (const parent of parents) {
			const inherited = this.resolveConstraints(parent.name, new Set(visited));
			if (inherited.constraints) constraints = inherited.constraints;
			Object.assign(toolConstraints, inherited.toolConstraints);
		}
		if (role.constraints) constraints = role.constraints;
		Object.assign(toolConstraints, role.toolConstraints || {});
		return { ...(constraints ? { constraints } : {}), toolConstraints };
	}

	resolveToolAuth(roleName: string, toolName: string): ResourceAuth {
		const role = this.roles[roleName];
		if (!role) return { type: "none" };
		const overrides = this.resolveToolAuthMap(roleName);
		return overrides[toolName] || role.auth;
	}

	resolveAuthHeaders(
		roleName: string,
		secrets: SecretsProvider,
		toolName?: string,
	): Record<string, string> {
		const role = this.roles[roleName];
		if (!role) return {};
		const auth = toolName ? this.resolveToolAuth(roleName, toolName) : role.auth;
		return authHeadersFromResourceAuth(auth, secrets);
	}

	getAuthStatus(
		roleName: string,
		secrets: SecretsProvider,
		toolName?: string,
	): ResourceAuthStatus {
		const role = this.roles[roleName];
		if (!role) {
			return { authType: "none", configured: true, source: "none" };
		}
		const auth = toolName ? this.resolveToolAuth(roleName, toolName) : role.auth;
		return authStatusFromResourceAuth(auth, secrets);
	}
}

export class BuiltinResource extends BaseResource {
	readonly kind = "builtin" as const;

	constructor(
		id: string,
		description: string,
		roles: Record<string, ResourceRoleDefinition>,
		keys?: Record<string, ResourceAuth>,
	) {
		super({ id, description, locked: true, keys, roles });
	}
}

export class CustomResource extends BaseResource {
	readonly kind: "bucket" | "custom";
	readonly endpoint?: string;

	constructor(opts: {
		id: string;
		kind: "bucket" | "custom";
		endpoint?: string;
		description?: string;
		keys?: Record<string, ResourceAuth>;
		roles: Record<string, ResourceRoleDefinition>;
	}) {
		super({
			id: opts.id,
			description: opts.description,
			locked: false,
			keys: opts.keys,
			roles: opts.roles,
		});
		this.kind = opts.kind;
		this.endpoint = opts.endpoint;
	}
}

export function normalizeSecretRef(raw?: string): string {
	const trimmed = (raw || "").trim();
	if (!trimmed) return "";
	const wrapped = trimmed.match(/^\$\{([A-Za-z0-9_]+)\}$/);
	if (wrapped) return wrapped[1];
	const dollar = trimmed.match(/^\$([A-Za-z0-9_]+)$/);
	if (dollar) return dollar[1];
	return trimmed;
}

export function resolveKeySpecToAuth(
	spec: ResourceKeySpec,
	keyName?: string,
): ResourceAuth {
	const tag = keyName ? { keyName } : {};
	// Lower-cased as written; unknown values are kept (and fall through to bearer below).
	const explicitType: string | undefined = spec.type?.toLowerCase();
	const secretRef = normalizeSecretRef(spec.secret);

	if (explicitType === "none" || (!secretRef && explicitType !== "basic")) {
		return { type: "none", ...tag };
	}

	const inferredType: string =
		explicitType ||
		(spec.username !== undefined
			? "basic"
			: spec.prefix !== undefined ||
				  (spec.header !== undefined &&
						spec.header.trim().toLowerCase() !== "authorization")
				? "header"
				: "bearer");

	if (inferredType === "basic") {
		if (!secretRef) return { type: "none", ...tag };
		return {
			type: "basic_secret",
			username: spec.username || "",
			secretRef,
			...tag,
		};
	}

	if (inferredType === "header") {
		return {
			type: "header_secret",
			secretRef,
			headerName: (spec.header || "Authorization").trim(),
			...(spec.prefix ? { prefix: spec.prefix } : {}),
			...tag,
		};
	}

	return {
		type: "bearer_secret",
		secretRef,
		headerName: (spec.header || "Authorization").trim(),
		...tag,
	};
}

export function parseResourceAuth(header?: string, value?: string): ResourceAuth {
	const val = (value || "").trim();
	const hdr = (header || "Authorization").trim();
	if (!val) return { type: "none" };

	const bearerMatch = val.match(/^Bearer\s+\$\{([A-Za-z0-9_]+)\}$/i);
	if (bearerMatch) {
		return { type: "bearer_secret", secretRef: bearerMatch[1], headerName: hdr };
	}
	const basicMatch = val.match(/^Basic\s+\$\{([A-Za-z0-9_]+)\}$/i);
	if (basicMatch) {
		return { type: "basic_secret", username: "", secretRef: basicMatch[1] };
	}
	const rawMatch = val.match(/^\$\{([A-Za-z0-9_]+)\}$/);
	if (rawMatch) {
		return { type: "header_secret", secretRef: rawMatch[1], headerName: hdr };
	}
	const anyRef = val.match(/\$\{([A-Za-z0-9_]+)\}/);
	if (anyRef) {
		return {
			type: "header_secret",
			secretRef: anyRef[1],
			headerName: hdr,
			prefix: val.slice(0, val.indexOf("${")),
		};
	}
	return { type: "none" };
}

export function formatAuthPlaceholder(auth: ResourceAuth): {
	header?: string;
	value?: string;
} {
	if (auth.type === "none") return {};
	if (auth.type === "bearer_secret") {
		return {
			header: auth.headerName || "Authorization",
			value: `Bearer \${${auth.secretRef}}`,
		};
	}
	if (auth.type === "header_secret") {
		return {
			header: auth.headerName,
			value: `${auth.prefix || ""}\${${auth.secretRef}}`,
		};
	}
	return { header: "Authorization", value: `Basic \${${auth.secretRef}}` };
}
