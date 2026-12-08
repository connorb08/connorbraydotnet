import {
	BUILTIN_RESOURCE_SPECS,
	SUPPORTED_STORAGE_DRIVERS,
	createStorageContainer,
	loadProviders as loadProvidersFromFile,
	loadResourceRegistry as loadRegistryFromFile,
	loadResourceSpecs,
	parseFrontmatter,
	parseMarkdownToDocument,
	serializeDocumentToMarkdown,
	validateWorkspaceDocument,
	type AgentDocument,
	type DocumentValidationResult,
	type ProviderSpec,
	type ProvidersFile,
	type Resource,
	type ResourceSpec,
	type RoleSpec,
	type SkillDocument,
	type StorageContainer,
	type StorageContainerOptions,
	type StorageDriverInfo,
	type TopLevelDocument,
	type TopLevelDocumentKind,
	type WorkflowDocument,
	type WorkspaceBackendDescriptor,
	type WorkspaceDocument,
	type WorkspaceDocumentOf,
	type WorkspaceEntityKind,
	type WorkspaceJsonSnapshot,
	type WorkspaceMarkdownBundle,
	type WorkspaceStorageBackend,
} from "@agent-stack/resources";
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";

export const WORKSPACE_DIR =
	process.env.WORKSPACE_DIR || path.resolve(process.cwd(), "../workspace");
export const WORKSPACE_JSON_MIRROR_DIR =
	process.env.WORKSPACE_JSON_MIRROR_DIR || undefined;
export const BUILTIN_RESOURCES = BUILTIN_RESOURCE_SPECS;

export {
	SUPPORTED_STORAGE_DRIVERS,
	parseFrontmatter,
	parseMarkdownToDocument,
	serializeDocumentToMarkdown,
	validateWorkspaceDocument,
	type AgentDocument,
	type DocumentValidationResult,
	type ProviderSpec,
	type ProvidersFile,
	type Resource,
	type ResourceSpec,
	type RoleSpec,
	type SkillDocument,
	type StorageDriverInfo,
	type TopLevelDocument,
	type TopLevelDocumentKind,
	type WorkflowDocument,
	type WorkspaceBackendDescriptor,
	type WorkspaceDocument,
	type WorkspaceDocumentOf,
	type WorkspaceEntityKind,
	type WorkspaceJsonSnapshot,
	type WorkspaceMarkdownBundle,
	type WorkspaceStorageBackend,
};

let storageContainer: StorageContainer | null = null;

/**
 * Returns the Awilix DI container managing workspace storage backends.
 * Driver selection is controlled by `WORKSPACE_STORAGE_DRIVER` (defaults to `filesystem`).
 */
export function getStorageContainer(): StorageContainer {
	if (!storageContainer) {
		storageContainer = createStorageContainer({
			env: process.env,
			fallbackWorkspaceDir: WORKSPACE_DIR,
		});
	}
	return storageContainer;
}

/**
 * Re-initializes the Awilix storage container (useful for tests or registering custom drivers).
 */
export function resetStorageContainer(
	options?: StorageContainerOptions,
): StorageContainer {
	storageContainer = createStorageContainer({
		env: process.env,
		fallbackWorkspaceDir: WORKSPACE_DIR,
		...options,
	});
	return storageContainer;
}

/**
 * Resolves the active `WorkspaceStorageBackend` from the Awilix DI container.
 */
export function getWorkspaceBackend(): WorkspaceStorageBackend {
	return getStorageContainer().resolveBackend();
}

export interface MarkdownEntry {
	kind: WorkspaceEntityKind;
	filename: string;
	name: string;
	frontmatter: Record<string, unknown>;
	body: string;
	raw: string;
}

function safeName(name: string): string {
	const clean = name
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9_-]/g, "_");
	if (!clean) throw new Error("Invalid name");
	return clean;
}

export async function listWorkspaceDocuments<K extends WorkspaceEntityKind>(
	kind: K,
): Promise<WorkspaceDocumentOf<K>[]> {
	return getWorkspaceBackend().listDocuments(kind);
}

export async function getWorkspaceDocument<K extends WorkspaceEntityKind>(
	kind: K,
	id: string,
): Promise<WorkspaceDocumentOf<K> | null> {
	return getWorkspaceBackend().getDocument(kind, id);
}

export async function saveWorkspaceDocument<K extends WorkspaceEntityKind>(
	doc: WorkspaceDocumentOf<K>,
): Promise<WorkspaceDocumentOf<K>> {
	const validation = validateWorkspaceDocument(doc);
	if (!validation.valid) {
		const errors = validation.issues
			.filter((i) => i.severity === "error")
			.map((i) => `${i.field}: ${i.message}`)
			.join("; ");
		throw new Error(`Validation failed: ${errors}`);
	}
	return getWorkspaceBackend().saveDocument(doc);
}

export async function deleteWorkspaceDocument(
	kind: WorkspaceEntityKind,
	id: string,
): Promise<void> {
	return getWorkspaceBackend().deleteDocument(kind, id);
}

export async function readTopLevelDocument(
	kind: TopLevelDocumentKind,
): Promise<TopLevelDocument> {
	return getWorkspaceBackend().readTopLevel(kind);
}

export async function writeTopLevelDocument(
	kind: TopLevelDocumentKind,
	content: string,
): Promise<TopLevelDocument> {
	return getWorkspaceBackend().writeTopLevel(kind, content);
}

export async function exportWorkspaceMarkdown(
	kind: WorkspaceEntityKind,
	id: string,
): Promise<{ filename: string; content: string } | null> {
	return getWorkspaceBackend().exportMarkdown(kind, id);
}

export async function exportAllWorkspaceMarkdown(): Promise<WorkspaceMarkdownBundle> {
	return getWorkspaceBackend().exportAllMarkdown();
}

export async function exportWorkspaceJsonSnapshot(): Promise<WorkspaceJsonSnapshot> {
	return getWorkspaceBackend().exportJsonSnapshot();
}

export function readTopLevelFile(name: TopLevelDocumentKind): string {
	const p = path.join(WORKSPACE_DIR, name);
	return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : "";
}

export function writeTopLevelFile(name: TopLevelDocumentKind, content: string): void {
	fs.mkdirSync(WORKSPACE_DIR, { recursive: true });
	fs.writeFileSync(path.join(WORKSPACE_DIR, name), content, "utf8");
}

export function listMarkdownEntries(kind: WorkspaceEntityKind): MarkdownEntry[] {
	const dir = path.join(WORKSPACE_DIR, kind);
	if (!fs.existsSync(dir)) return [];
	return fs
		.readdirSync(dir)
		.filter((f) => f.endsWith(".md") && !f.startsWith("."))
		.toSorted()
		.map((filename) => {
			const raw = fs.readFileSync(path.join(dir, filename), "utf8");
			const { frontmatter, body } = parseFrontmatter(raw);
			const name =
				typeof frontmatter.name === "string" && frontmatter.name
					? frontmatter.name
					: filename.replace(/\.md$/, "");
			return { kind, filename, name, frontmatter, body, raw };
		});
}

export function saveMarkdownEntry(
	kind: WorkspaceEntityKind,
	name: string,
	rawContent: string,
): string {
	const clean = safeName(name);
	const dir = path.join(WORKSPACE_DIR, kind);
	fs.mkdirSync(dir, { recursive: true });
	const filename = `${clean}.md`;
	fs.writeFileSync(path.join(dir, filename), rawContent.replace(/\r\n/g, "\n"), "utf8");
	return filename;
}

export function deleteMarkdownEntry(kind: WorkspaceEntityKind, filename: string): void {
	const base = path.basename(filename);
	if (!base.endsWith(".md")) throw new Error("Only .md files can be deleted");
	const full = path.join(WORKSPACE_DIR, kind, base);
	if (fs.existsSync(full)) fs.unlinkSync(full);
}

export function loadResources(): Record<string, ResourceSpec> {
	return loadResourceSpecs(path.join(WORKSPACE_DIR, "resources.yaml"));
}

export function loadResourceRegistry(): Map<string, Resource> {
	return loadRegistryFromFile(path.join(WORKSPACE_DIR, "resources.yaml"));
}

export function saveCustomResources(resources: Record<string, ResourceSpec>): void {
	const customOnly: Record<string, ResourceSpec> = {};
	for (const [name, spec] of Object.entries(resources)) {
		if (BUILTIN_RESOURCE_SPECS[name]) continue;
		customOnly[name] = spec;
	}
	const header =
		"# Unified Resource & Role Registry (built-in `memory` & `artifacts` always exist)\n\n";
	fs.mkdirSync(WORKSPACE_DIR, { recursive: true });
	fs.writeFileSync(
		path.join(WORKSPACE_DIR, "resources.yaml"),
		header + YAML.stringify({ resources: customOnly }),
		"utf8",
	);
}

export function loadProviders(): ProvidersFile {
	return loadProvidersFromFile(path.join(WORKSPACE_DIR, "providers.yaml"), {
		llmProvider: process.env.LLM_PROVIDER || "openai",
		llmBaseURL: process.env.LLM_BASE_URL || "https://openrouter.ai/api/v1",
		llmAPIKey: process.env.LLM_API_KEY || "",
		llmModel: process.env.LLM_MODEL || "deepseek/deepseek-v4.1-flash-1017",
	});
}

export function saveProviders(pf: ProvidersFile): void {
	const header = "# Multi-LLM Provider Registry\n\n";
	fs.mkdirSync(WORKSPACE_DIR, { recursive: true });
	fs.writeFileSync(
		path.join(WORKSPACE_DIR, "providers.yaml"),
		header + YAML.stringify(pf),
		"utf8",
	);
}
