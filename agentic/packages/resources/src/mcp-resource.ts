import {
	BaseResource,
	formatAuthPlaceholder,
	type GatewayTargetSpec,
	type ResourceAuth,
	type ResourceRoleDefinition,
} from "./base";

function sanitizeTargetName(raw: string): string {
	return raw.toLowerCase().replace(/[^a-z0-9.-]/g, "-");
}

function authIdentity(auth: ResourceAuth): string {
	const p = formatAuthPlaceholder(auth);
	return `${auth.keyName || ""}|${p.header || ""}|${p.value || ""}`;
}

function authHeaderSignature(auth: ResourceAuth): string {
	const p = formatAuthPlaceholder(auth);
	return `${p.header || ""}|${p.value || ""}`;
}

function keySlugForToolAuth(auth: ResourceAuth, toolName: string): string {
	if (auth.keyName) return auth.keyName;
	if (auth.type !== "none" && auth.secretRef) return auth.secretRef;
	return toolName;
}

function buildGatewayTargetSpec(
	name: string,
	url: string,
	auth: ResourceAuth,
): GatewayTargetSpec {
	const placeholder = formatAuthPlaceholder(auth);
	// Strip inbound agent Authorization header unless we overwrite Authorization directly
	const overwritesAuth = placeholder.header?.toLowerCase() === "authorization";
	return {
		name,
		host: url,
		authHeader: placeholder.header,
		authPlaceholder: placeholder.value,
		stripInboundAuth: !overwritesAuth,
	};
}

/**
 * McpResource implements Resource for upstream MCP servers proxied via agentgateway.
 * Automatically splits targets per profile (`<id>-<profile>`) when profiles carry distinct
 * Vault secrets, splits per-tool credential overrides into dedicated targets
 * (`<id>-<profile>-<key>`), and strips inbound agent Authorization headers whenever an
 * upstream target uses a custom header or no auth.
 */
export class McpResource extends BaseResource {
	readonly kind = "mcp" as const;
	readonly url: string;
	readonly transport = "streamable-http" as const;

	constructor(opts: {
		id: string;
		url: string;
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
		this.url = opts.url;
	}

	hasDistinctRoleAuth(): boolean {
		const sigs = new Set(
			Object.values(this.roles).map((r) => authHeaderSignature(r.auth)),
		);
		return sigs.size > 1;
	}

	gatewayTargetNameForRole(roleName: string): string {
		const raw = this.hasDistinctRoleAuth() ? `${this.id}-${roleName}` : this.id;
		return sanitizeTargetName(raw);
	}

	/**
	 * Returns a map of `toolName -> dedicatedTargetName` for tools permitted by `roleName`
	 * that carry a distinct `tool_auth` credential override (`<resource>-<profile>-<key>`).
	 */
	getToolTargetOverrides(roleName: string): Record<string, string> {
		const role = this.roles[roleName];
		if (!role) return {};

		const toolAuthMap = this.resolveToolAuthMap(roleName);
		const toolNames = Object.keys(toolAuthMap).toSorted();
		if (toolNames.length === 0) return {};

		const allowedTools = this.resolveTools([roleName]);
		const denySet = new Set(this.resolveDenyTools([roleName]));
		const isWildcard = allowedTools.includes("*");
		const allowedSet = new Set(allowedTools);
		const defaultId = authIdentity(role.auth);

		const out: Record<string, string> = {};
		const targetAuthSig = new Map<string, string>();

		for (const toolName of toolNames) {
			if (denySet.has(toolName)) continue;
			if (!isWildcard && !allowedSet.has(toolName)) continue;

			const toolAuth = toolAuthMap[toolName];
			if (authIdentity(toolAuth) === defaultId) continue;

			const slug = keySlugForToolAuth(toolAuth, toolName);
			let tname = sanitizeTargetName(`${this.id}-${roleName}-${slug}`);
			const hdrSig = authHeaderSignature(toolAuth);
			const existingSig = targetAuthSig.get(tname);
			if (existingSig !== undefined && existingSig !== hdrSig) {
				tname = sanitizeTargetName(`${this.id}-${roleName}-${toolName}-${slug}`);
			}
			targetAuthSig.set(tname, hdrSig);
			out[toolName] = tname;
		}

		return out;
	}

	gatewayTargetNameForTool(roleName: string, toolName: string): string {
		const overrides = this.getToolTargetOverrides(roleName);
		return overrides[toolName] || this.gatewayTargetNameForRole(roleName);
	}

	toGatewayTargets(roleName?: string): GatewayTargetSpec[] {
		const names = roleName ? [roleName] : Object.keys(this.roles);
		const seen = new Map<string, GatewayTargetSpec>();

		for (const rn of names) {
			const role = this.roles[rn];
			if (!role) continue;

			const defaultTargetName = this.gatewayTargetNameForRole(rn);
			if (!seen.has(defaultTargetName)) {
				seen.set(
					defaultTargetName,
					buildGatewayTargetSpec(defaultTargetName, this.url, role.auth),
				);
			}

			const overrides = this.getToolTargetOverrides(rn);
			const toolAuthMap = this.resolveToolAuthMap(rn);
			for (const [toolName, targetName] of Object.entries(overrides)) {
				if (seen.has(targetName)) continue;
				const auth = toolAuthMap[toolName];
				if (!auth) continue;
				seen.set(targetName, buildGatewayTargetSpec(targetName, this.url, auth));
			}
		}

		return [...seen.values()].toSorted((a, b) => a.name.localeCompare(b.name));
	}
}
