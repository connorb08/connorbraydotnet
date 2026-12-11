import {
	normalizeWorkflowSteps,
	parseFrontmatter,
	serializeWorkflowSteps,
	type WorkflowStep,
} from "./workspace-types";
import YAML from "yaml";

/**
 * Schema version for JSON-serialized workspace documents & bundles.
 * Increment when breaking changes are introduced to the JSON representation.
 */
export const WORKSPACE_DOCUMENT_SCHEMA_VERSION = 1 as const;

export type WorkspaceEntityKind = "agents" | "skills" | "workflows";
export type TopLevelDocumentKind = "SOUL.md" | "MEMORY.md";
export type WorkspaceDocumentKind = WorkspaceEntityKind | TopLevelDocumentKind;
export type WorkflowExecutionType = "sequential" | "parallel" | "loop";

/**
 * Permission reference string: `<resource>:<role>` or explicit deny `!<resource>:<role>`.
 */
export type PermissionRef = string;

export interface ParsedPermissionRef {
	resource: string;
	role: string;
	deny: boolean;
	raw: PermissionRef;
}

export interface AgentMetadata {
	name: string;
	description: string;
	default: boolean;
	provider: string;
	model: string;
	mcp_url: string;
	mcp_token_env: string;
	skills: string[];
	sub_agents: string[];
	permissions: PermissionRef[];
	include_memory: boolean;
}

export interface SkillMetadata {
	name: string;
	description: string;
	provider: string;
	model: string;
	permissions: PermissionRef[];
}

export interface WorkflowMetadata {
	name: string;
	type: WorkflowExecutionType;
	description: string;
	default: boolean;
	provider: string;
	model: string;
	/** Ordered steps, each with optional step-specific notes / runbook. */
	steps: WorkflowStep[];
	max_iterations?: number;
	permissions: PermissionRef[];
}

export interface WorkspaceMetadataByKind {
	agents: AgentMetadata;
	skills: SkillMetadata;
	workflows: WorkflowMetadata;
}

export interface BaseWorkspaceDocument<
	K extends WorkspaceEntityKind,
	M = WorkspaceMetadataByKind[K],
> {
	schemaVersion: typeof WORKSPACE_DOCUMENT_SCHEMA_VERSION;
	kind: K;
	/** File stem / stable identifier (e.g. `todo_agent`, `vikunja-triage`). */
	id: string;
	/** Canonical Markdown filename (e.g. `todo_agent.md`). */
	filename: string;
	/** Structured metadata parsed from YAML frontmatter. */
	metadata: M;
	/** Markdown body (instructions / prompt / documentation). */
	body: string;
	/**
	 * Preserved unknown frontmatter keys so round-tripping Markdown -> JSON -> Markdown
	 * never strips custom or future fields.
	 */
	extraFrontmatter?: Record<string, unknown>;
	/** ISO-8601 timestamp of last modification, if known by the storage backend. */
	updatedAt?: string;
}

export type AgentDocument = BaseWorkspaceDocument<"agents", AgentMetadata>;
export type SkillDocument = BaseWorkspaceDocument<"skills", SkillMetadata>;
export type WorkflowDocument = BaseWorkspaceDocument<"workflows", WorkflowMetadata>;

export type WorkspaceDocument = AgentDocument | SkillDocument | WorkflowDocument;

export type WorkspaceDocumentOf<K extends WorkspaceEntityKind> = Extract<
	WorkspaceDocument,
	{ kind: K }
>;

export interface TopLevelDocument {
	kind: TopLevelDocumentKind;
	filename: TopLevelDocumentKind;
	content: string;
	updatedAt?: string;
}

export interface WorkspaceJsonSnapshot {
	schemaVersion: typeof WORKSPACE_DOCUMENT_SCHEMA_VERSION;
	exportedAt: string;
	topLevel: Record<TopLevelDocumentKind, string>;
	agents: AgentDocument[];
	skills: SkillDocument[];
	workflows: WorkflowDocument[];
}

/** Map of workspace-relative `.md` paths (e.g. `agents/coordinator.md`) to raw Markdown. */
export type WorkspaceMarkdownBundle = Record<string, string>;

export interface DocumentValidationIssue {
	field: string;
	message: string;
	severity: "error" | "warning";
}

export interface DocumentValidationResult {
	valid: boolean;
	issues: DocumentValidationIssue[];
}

/**
 * Bidirectional codec converting between canonical `.md` files (YAML frontmatter + Markdown)
 * and strongly-typed JSON documents used by web forms, APIs, and non-filesystem backends.
 */
export interface WorkspaceDocumentCodec {
	parseMarkdown<K extends WorkspaceEntityKind>(
		kind: K,
		filename: string,
		rawMarkdown: string,
		updatedAt?: string,
	): WorkspaceDocumentOf<K>;
	toMarkdown(doc: WorkspaceDocument): string;
	toJson(doc: WorkspaceDocument, pretty?: boolean): string;
	fromJson<K extends WorkspaceEntityKind>(
		kind: K,
		rawJson: string,
	): WorkspaceDocumentOf<K>;
}

const KNOWN_AGENT_KEYS = new Set([
	"name",
	"description",
	"default",
	"provider",
	"model",
	"mcp_url",
	"mcp_token_env",
	"skills",
	"sub_agents",
	"permissions",
	"include_memory",
]);

const KNOWN_SKILL_KEYS = new Set([
	"name",
	"description",
	"provider",
	"model",
	"permissions",
]);

const KNOWN_WORKFLOW_KEYS = new Set([
	"name",
	"type",
	"description",
	"default",
	"provider",
	"model",
	"steps",
	"max_iterations",
	"permissions",
]);

export function slugifyEntityId(name: string): string {
	const clean = name
		.trim()
		.toLowerCase()
		.replace(/\.md$/i, "")
		.replace(/[^a-z0-9_-]/g, "_")
		.replace(/_+/g, "_")
		.replace(/^_|_$/g, "");
	if (!clean) {
		throw new Error("Entity ID must contain at least one letter or number");
	}
	return clean;
}

export function parsePermissionRef(raw: string): ParsedPermissionRef | null {
	const trimmed = raw.trim();
	if (!trimmed) return null;
	const deny = trimmed.startsWith("!");
	const clean = deny ? trimmed.slice(1).trim() : trimmed;
	const colonIdx = clean.indexOf(":");
	if (colonIdx <= 0 || colonIdx === clean.length - 1) return null;
	const resource = clean.slice(0, colonIdx).trim();
	const role = clean.slice(colonIdx + 1).trim();
	if (!resource || !role) return null;
	return {
		resource,
		role,
		deny,
		raw: `${deny ? "!" : ""}${resource}:${role}`,
	};
}

export function formatPermissionRef(parsed: {
	resource: string;
	role: string;
	deny?: boolean;
}): PermissionRef {
	return `${parsed.deny ? "!" : ""}${parsed.resource.trim()}:${parsed.role.trim()}`;
}

function asString(v: unknown, fallback = ""): string {
	return typeof v === "string" ? v : fallback;
}

function asBoolean(v: unknown, fallback = false): boolean {
	return typeof v === "boolean" ? v : fallback;
}

function asStringArray(v: unknown): string[] {
	if (!Array.isArray(v)) return [];
	return v.map((item) => String(item).trim()).filter(Boolean);
}

function asOptionalPositiveInt(v: unknown): number | undefined {
	if (typeof v === "number" && Number.isFinite(v) && v > 0) {
		return Math.floor(v);
	}
	if (typeof v === "string" && v.trim()) {
		const n = Number(v);
		if (Number.isFinite(n) && n > 0) return Math.floor(n);
	}
	return undefined;
}

function extractExtraFrontmatter(
	fm: Record<string, unknown>,
	knownKeys: Set<string>,
): Record<string, unknown> | undefined {
	const extra: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(fm)) {
		if (!knownKeys.has(k) && v !== undefined) {
			extra[k] = v;
		}
	}
	return Object.keys(extra).length > 0 ? extra : undefined;
}

function normalizeWorkflowType(v: unknown): WorkflowExecutionType {
	if (v === "parallel" || v === "loop" || v === "sequential") return v;
	return "sequential";
}

// Generic overload + non-generic implementation: TS cannot narrow `K` from `kind === "..."`
// checks, so the implementation returns the union and the overload keeps the per-kind type.
export function parseMarkdownToDocument<K extends WorkspaceEntityKind>(
	kind: K,
	filename: string,
	rawMarkdown: string,
	updatedAt?: string,
): WorkspaceDocumentOf<K>;
export function parseMarkdownToDocument(
	kind: WorkspaceEntityKind,
	filename: string,
	rawMarkdown: string,
	updatedAt?: string,
): WorkspaceDocument {
	const baseFilename = filename.endsWith(".md") ? filename : `${filename}.md`;
	const id = baseFilename.replace(/\.md$/i, "");
	const { frontmatter, body } = parseFrontmatter(rawMarkdown);
	const fm = frontmatter as Record<string, unknown>;

	if (kind === "agents") {
		const doc: AgentDocument = {
			schemaVersion: WORKSPACE_DOCUMENT_SCHEMA_VERSION,
			kind: "agents",
			id,
			filename: baseFilename,
			metadata: {
				name: asString(fm.name, id) || id,
				description: asString(fm.description),
				default: asBoolean(fm.default, false),
				provider: asString(fm.provider),
				model: asString(fm.model),
				mcp_url: asString(fm.mcp_url),
				mcp_token_env: asString(fm.mcp_token_env),
				skills: asStringArray(fm.skills),
				sub_agents: asStringArray(fm.sub_agents),
				permissions: asStringArray(fm.permissions),
				include_memory:
					fm.include_memory === undefined ? true : asBoolean(fm.include_memory, true),
			},
			body,
			extraFrontmatter: extractExtraFrontmatter(fm, KNOWN_AGENT_KEYS),
			updatedAt,
		};
		return doc;
	}

	if (kind === "skills") {
		const doc: SkillDocument = {
			schemaVersion: WORKSPACE_DOCUMENT_SCHEMA_VERSION,
			kind: "skills",
			id,
			filename: baseFilename,
			metadata: {
				name: asString(fm.name, id) || id,
				description: asString(fm.description),
				provider: asString(fm.provider),
				model: asString(fm.model),
				permissions: asStringArray(fm.permissions),
			},
			body,
			extraFrontmatter: extractExtraFrontmatter(fm, KNOWN_SKILL_KEYS),
			updatedAt,
		};
		return doc;
	}

	const doc: WorkflowDocument = {
		schemaVersion: WORKSPACE_DOCUMENT_SCHEMA_VERSION,
		kind: "workflows",
		id,
		filename: baseFilename,
		metadata: {
			name: asString(fm.name, id) || id,
			type: normalizeWorkflowType(fm.type),
			description: asString(fm.description),
			default: asBoolean(fm.default, false),
			provider: asString(fm.provider),
			model: asString(fm.model),
			steps: normalizeWorkflowSteps(fm.steps),
			max_iterations: asOptionalPositiveInt(fm.max_iterations),
			permissions: asStringArray(fm.permissions),
		},
		body,
		extraFrontmatter: extractExtraFrontmatter(fm, KNOWN_WORKFLOW_KEYS),
		updatedAt,
	};
	return doc;
}

/**
 * Serializes a structured WorkspaceDocument back into canonical `.md` format
 * with clean YAML frontmatter (omitting empty/default optional fields for readability).
 */
export function serializeDocumentToMarkdown(doc: WorkspaceDocument): string {
	const fm: Record<string, unknown> = {};

	if (doc.kind === "agents") {
		const m = doc.metadata;
		fm.name = m.name.trim() || doc.id;
		if (m.default) fm.default = true;
		if (m.description.trim()) fm.description = m.description.trim();
		if (m.provider.trim()) fm.provider = m.provider.trim();
		if (m.model.trim()) fm.model = m.model.trim();
		if (m.mcp_url.trim()) fm.mcp_url = m.mcp_url.trim();
		if (m.mcp_token_env.trim()) fm.mcp_token_env = m.mcp_token_env.trim();
		if (m.skills.length > 0) fm.skills = m.skills;
		if (m.sub_agents.length > 0) fm.sub_agents = m.sub_agents;
		if (m.permissions.length > 0) fm.permissions = m.permissions;
		if (!m.include_memory) fm.include_memory = false;
	} else if (doc.kind === "skills") {
		const m = doc.metadata;
		fm.name = m.name.trim() || doc.id;
		if (m.description.trim()) fm.description = m.description.trim();
		if (m.provider.trim()) fm.provider = m.provider.trim();
		if (m.model.trim()) fm.model = m.model.trim();
		if (m.permissions.length > 0) fm.permissions = m.permissions;
	} else {
		const m = doc.metadata;
		fm.name = m.name.trim() || doc.id;
		fm.type = m.type || "sequential";
		if (m.default) fm.default = true;
		if (m.description.trim()) fm.description = m.description.trim();
		if (m.provider.trim()) fm.provider = m.provider.trim();
		if (m.model.trim()) fm.model = m.model.trim();
		if (m.steps.length > 0) fm.steps = serializeWorkflowSteps(m.steps);
		if (m.type === "loop" && m.max_iterations && m.max_iterations > 0) {
			fm.max_iterations = m.max_iterations;
		}
		if (m.permissions.length > 0) fm.permissions = m.permissions;
	}

	if (doc.extraFrontmatter) {
		for (const [k, v] of Object.entries(doc.extraFrontmatter)) {
			if (!(k in fm) && v !== undefined) {
				fm[k] = v;
			}
		}
	}

	const yamlBlock = YAML.stringify(fm, { lineWidth: 0 }).trimEnd();
	const bodyTrimmed = doc.body.replace(/\r\n/g, "\n").trim();
	return bodyTrimmed
		? `---\n${yamlBlock}\n---\n\n${bodyTrimmed}\n`
		: `---\n${yamlBlock}\n---\n`;
}

export function serializeDocumentToJson(doc: WorkspaceDocument, pretty = true): string {
	return JSON.stringify(doc, null, pretty ? 2 : 0);
}

/** Untrusted JSON document input: every field is re-validated before use. */
interface RawJsonDocument {
	id?: unknown;
	metadata?: Record<string, unknown>;
	body?: unknown;
	extraFrontmatter?: Record<string, unknown>;
	updatedAt?: unknown;
}

export function parseDocumentFromJson<K extends WorkspaceEntityKind>(
	kind: K,
	rawJson: string,
): WorkspaceDocumentOf<K>;
export function parseDocumentFromJson(
	kind: WorkspaceEntityKind,
	rawJson: string,
): WorkspaceDocument {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- JSON boundary: fields are loosely typed (unknown / records) and each is type-checked below.
	const parsed = JSON.parse(rawJson) as RawJsonDocument;
	const id = slugifyEntityId(
		typeof parsed.id === "string" && parsed.id
			? parsed.id
			: typeof parsed.metadata?.name === "string" && parsed.metadata.name
				? parsed.metadata.name
				: "untitled",
	);
	const filename = `${id}.md`;
	const body = typeof parsed.body === "string" ? parsed.body : "";
	const extraFrontmatter =
		parsed.extraFrontmatter && typeof parsed.extraFrontmatter === "object"
			? parsed.extraFrontmatter
			: undefined;
	const meta = parsed.metadata || {};

	if (kind === "agents") {
		return {
			schemaVersion: WORKSPACE_DOCUMENT_SCHEMA_VERSION,
			kind: "agents",
			id,
			filename,
			metadata: {
				name: asString(meta.name, id) || id,
				description: asString(meta.description),
				default: asBoolean(meta.default, false),
				provider: asString(meta.provider),
				model: asString(meta.model),
				mcp_url: asString(meta.mcp_url),
				mcp_token_env: asString(meta.mcp_token_env),
				skills: asStringArray(meta.skills),
				sub_agents: asStringArray(meta.sub_agents),
				permissions: asStringArray(meta.permissions),
				include_memory:
					meta.include_memory === undefined ? true : asBoolean(meta.include_memory, true),
			},
			body,
			extraFrontmatter,
			updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : undefined,
		};
	}

	if (kind === "skills") {
		return {
			schemaVersion: WORKSPACE_DOCUMENT_SCHEMA_VERSION,
			kind: "skills",
			id,
			filename,
			metadata: {
				name: asString(meta.name, id) || id,
				description: asString(meta.description),
				provider: asString(meta.provider),
				model: asString(meta.model),
				permissions: asStringArray(meta.permissions),
			},
			body,
			extraFrontmatter,
			updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : undefined,
		};
	}

	return {
		schemaVersion: WORKSPACE_DOCUMENT_SCHEMA_VERSION,
		kind: "workflows",
		id,
		filename,
		metadata: {
			name: asString(meta.name, id) || id,
			type: normalizeWorkflowType(meta.type),
			description: asString(meta.description),
			default: asBoolean(meta.default, false),
			provider: asString(meta.provider),
			model: asString(meta.model),
			steps: normalizeWorkflowSteps(meta.steps),
			max_iterations: asOptionalPositiveInt(meta.max_iterations),
			permissions: asStringArray(meta.permissions),
		},
		body,
		extraFrontmatter,
		updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : undefined,
	};
}

export function validateWorkspaceDocument(
	doc: WorkspaceDocument,
): DocumentValidationResult {
	const issues: DocumentValidationIssue[] = [];

	if (!doc.id.trim()) {
		issues.push({ field: "id", message: "Document ID is required", severity: "error" });
	}
	if (!doc.metadata.name.trim()) {
		issues.push({
			field: "metadata.name",
			message: "Name is required",
			severity: "error",
		});
	}
	for (const perm of doc.metadata.permissions) {
		if (!parsePermissionRef(perm)) {
			issues.push({
				field: "metadata.permissions",
				message: `Invalid permission format "${perm}" (expected "<resource>:<role>" or "!<resource>:<role>")`,
				severity: "error",
			});
		}
	}

	if (doc.kind === "workflows") {
		for (const [idx, step] of doc.metadata.steps.entries()) {
			for (const perm of step.permissions) {
				if (!parsePermissionRef(perm)) {
					issues.push({
						field: `metadata.steps.${idx}.permissions`,
						message: `Step ${idx + 1} (${step.agent}): invalid permission format "${perm}"`,
						severity: "error",
					});
				}
			}
		}
		if (doc.metadata.steps.length === 0) {
			issues.push({
				field: "metadata.steps",
				message: "Workflow should include at least one agent step",
				severity: "warning",
			});
		}
		if (
			doc.metadata.type === "loop" &&
			(!doc.metadata.max_iterations || doc.metadata.max_iterations < 1)
		) {
			issues.push({
				field: "metadata.max_iterations",
				message: "Loop workflows should specify max_iterations >= 1",
				severity: "warning",
			});
		}
	}

	if (doc.kind === "agents" && !doc.body.trim()) {
		issues.push({
			field: "body",
			message: "Agent system instructions are empty",
			severity: "warning",
		});
	}

	return {
		valid: !issues.some((i) => i.severity === "error"),
		issues,
	};
}

export function createEmptyDocument<K extends WorkspaceEntityKind>(
	kind: K,
	id?: string,
): WorkspaceDocumentOf<K>;
export function createEmptyDocument(
	kind: WorkspaceEntityKind,
	id = "",
): WorkspaceDocument {
	const cleanId = id ? slugifyEntityId(id) : "";
	const filename = cleanId ? `${cleanId}.md` : "";

	if (kind === "agents") {
		const doc: AgentDocument = {
			schemaVersion: WORKSPACE_DOCUMENT_SCHEMA_VERSION,
			kind: "agents",
			id: cleanId,
			filename,
			metadata: {
				name: cleanId,
				description: "",
				default: false,
				provider: "",
				model: "",
				mcp_url: "",
				mcp_token_env: "",
				skills: [],
				sub_agents: [],
				permissions: ["memory:read", "artifacts:read"],
				include_memory: true,
			},
			body: "You are a specialized agent. Describe your responsibilities and tool guidelines here.",
		};
		return doc;
	}

	if (kind === "skills") {
		const doc: SkillDocument = {
			schemaVersion: WORKSPACE_DOCUMENT_SCHEMA_VERSION,
			kind: "skills",
			id: cleanId,
			filename,
			metadata: {
				name: cleanId,
				description: "",
				provider: "",
				model: "",
				permissions: [],
			},
			body: "## Skill Guidelines\n\n- Add reusable instructions and conventions here.",
		};
		return doc;
	}

	const doc: WorkflowDocument = {
		schemaVersion: WORKSPACE_DOCUMENT_SCHEMA_VERSION,
		kind: "workflows",
		id: cleanId,
		filename,
		metadata: {
			name: cleanId,
			type: "sequential",
			description: "",
			default: false,
			provider: "",
			model: "",
			steps: [],
			max_iterations: 3,
			permissions: [],
		},
		body: "Describe what this workflow orchestrates across its steps.",
	};
	return doc;
}

export function exportDocumentsToMarkdownBundle(input: {
	agents: AgentDocument[];
	skills: SkillDocument[];
	workflows: WorkflowDocument[];
	topLevel: Record<TopLevelDocumentKind, string>;
}): WorkspaceMarkdownBundle {
	const bundle: WorkspaceMarkdownBundle = {
		"SOUL.md": input.topLevel["SOUL.md"],
		"MEMORY.md": input.topLevel["MEMORY.md"],
	};
	for (const doc of [...input.agents, ...input.skills, ...input.workflows]) {
		bundle[`${doc.kind}/${doc.filename}`] = serializeDocumentToMarkdown(doc);
	}
	return bundle;
}

export const defaultMarkdownCodec: WorkspaceDocumentCodec = {
	parseMarkdown: parseMarkdownToDocument,
	toMarkdown: serializeDocumentToMarkdown,
	toJson: serializeDocumentToJson,
	fromJson: parseDocumentFromJson,
};
