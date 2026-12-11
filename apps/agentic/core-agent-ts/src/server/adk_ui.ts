import type { WorkspaceLoader } from "../workspace/loader.ts";
import { parseMarkdownFile } from "../workspace/parser.ts";
import {
	emptyWorkflowStep,
	normalizeWorkflowSteps,
	serializeWorkflowSteps,
	workflowStepNames,
	type WorkflowStep,
	type WorkflowStepRef,
} from "@agent-stack/resources";
import {
	LlmAgent,
	LoopAgent,
	ParallelAgent,
	SequentialAgent,
	isBaseAgent,
	isLlmAgent,
	type BaseAgent,
} from "@google/adk";
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import YAML from "yaml";

const SAFE_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_-]*$/;

const MIME_TYPES: Record<string, string> = {
	".html": "text/html; charset=utf-8",
	".js": "application/javascript; charset=utf-8",
	".mjs": "application/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".svg": "image/svg+xml",
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".ico": "image/x-icon",
	".woff": "font/woff",
	".woff2": "font/woff2",
	".ttf": "font/ttf",
	".wasm": "application/wasm",
	".map": "application/json; charset=utf-8",
	".txt": "text/plain; charset=utf-8",
};

let cachedBrowserDir: string | null | undefined;
let cachedDevtoolsVersion: string | undefined;

export function resolveAdkBrowserDir(): string | null {
	if (cachedBrowserDir !== undefined) return cachedBrowserDir;
	try {
		const req = createRequire(import.meta.url);
		const pkgPath = req.resolve("@google/adk-devtools/package.json");
		const pkg: unknown = req(pkgPath);
		const version =
			typeof pkg === "object" && pkg !== null && "version" in pkg
				? pkg.version
				: undefined;
		cachedDevtoolsVersion = (typeof version === "string" && version) || "2.5.0";
		const browserDir = path.join(path.dirname(pkgPath), "dist", "browser");
		cachedBrowserDir = existsSync(path.join(browserDir, "index.html"))
			? browserDir
			: null;
	} catch {
		cachedBrowserDir = null;
	}
	return cachedBrowserDir;
}

export function getAdkDevtoolsVersion(): string {
	if (!cachedDevtoolsVersion) {
		resolveAdkBrowserDir();
	}
	return cachedDevtoolsVersion || "2.5.0";
}

export function serveAdkDevUiRequest(
	pathname: string,
	url: URL,
	corsHeaders: Record<string, string>,
): Response | null {
	if (
		pathname === "/" ||
		pathname === "/ui" ||
		pathname === "/ui/" ||
		pathname === "/dev-ui"
	) {
		return Response.redirect(`${url.origin}/dev-ui/${url.search}`, 302);
	}

	if (!pathname.startsWith("/dev-ui/")) {
		return null;
	}

	const browserDir = resolveAdkBrowserDir();
	if (!browserDir) {
		return new Response(
			"Google ADK Dev UI assets (@google/adk-devtools) are not installed.",
			{
				status: 503,
				headers: { "Content-Type": "text/plain; charset=utf-8", ...corsHeaders },
			},
		);
	}

	const relRaw = pathname.slice("/dev-ui/".length);
	const rel = decodeURIComponent(relRaw);

	if (rel === "assets/config/runtime-config.json") {
		return new Response(JSON.stringify({ backendUrl: "" }), {
			status: 200,
			headers: { "Content-Type": "application/json; charset=utf-8", ...corsHeaders },
		});
	}

	const normalizedRel = rel === "" ? "index.html" : rel;
	const resolved = path.resolve(browserDir, normalizedRel);
	const rootPrefix = browserDir.endsWith(path.sep) ? browserDir : browserDir + path.sep;

	if (resolved !== browserDir && !resolved.startsWith(rootPrefix)) {
		return new Response("Forbidden", { status: 403, headers: corsHeaders });
	}

	let fileToServe = resolved;
	if (!existsSync(fileToServe) || !statSync(fileToServe).isFile()) {
		if (normalizedRel === "prism-dark.css" || normalizedRel === "prism-light.css") {
			return new Response("", {
				status: 200,
				headers: { "Content-Type": "text/css; charset=utf-8", ...corsHeaders },
			});
		}
		// Fallback to index.html for Angular SPA routes (no file extension)
		if (!path.extname(normalizedRel)) {
			fileToServe = path.join(browserDir, "index.html");
		} else {
			return new Response("Not Found", { status: 404, headers: corsHeaders });
		}
	}

	const ext = path.extname(fileToServe).toLowerCase();
	const contentType = MIME_TYPES[ext] || "application/octet-stream";
	const cacheControl =
		ext === ".html" || normalizedRel.endsWith("runtime-config.json")
			? "no-cache"
			: "public, max-age=3600";

	return new Response(Bun.file(fileToServe), {
		status: 200,
		headers: {
			"Content-Type": contentType,
			"Cache-Control": cacheControl,
			...corsHeaders,
		},
	});
}

// ---------------------------------------------------------------------------
// App Info & Graphviz DOT Serialization (for ADK Dev UI Graph / Event tabs)
// ---------------------------------------------------------------------------

export interface SerializedAgentNode {
	name: string;
	type: string;
	description?: string;
	model?: string;
	tools?: Array<{ name: string; type: string }>;
	sub_agents?: SerializedAgentNode[];
}

export function serializeAgentInfo(agent: BaseAgent): SerializedAgentNode {
	const serialized: SerializedAgentNode = {
		name: agent.name,
		type: "agent",
	};
	if (agent.description) {
		serialized.description = agent.description;
	}
	if (isLlmAgent(agent)) {
		const modelField = agent.model as unknown;
		if (typeof modelField === "string" && modelField) {
			serialized.model = modelField;
		} else if (modelField && typeof modelField === "object" && "model" in modelField) {
			const m = modelField.model;
			if (typeof m === "string" && m) serialized.model = m;
		}

		const toolNames: Array<{ name: string; type: string }> = [];
		for (const t of agent.tools ?? []) {
			const name =
				typeof t === "object" && t !== null && "name" in t ? t.name : undefined;
			if (typeof name === "string" && name) {
				toolNames.push({ name, type: "tool" });
			}
		}
		if (toolNames.length > 0) {
			serialized.tools = toolNames;
		}
	}

	if (agent.subAgents && agent.subAgents.length > 0) {
		serialized.sub_agents = agent.subAgents.map((sub) => serializeAgentInfo(sub));
	}

	return serialized;
}

export function serializeAppInfo(appName: string, rootAgent: BaseAgent) {
	return {
		name: appName,
		root_agent: serializeAgentInfo(rootAgent),
	};
}

export function navigateToAgentNode(
	root: BaseAgent,
	nodePath: string,
): BaseAgent | undefined {
	const parts = nodePath.split("/").filter(Boolean);
	if (parts.length === 0) return root;
	let current: BaseAgent = root;
	const startIdx = parts[0] === root.name ? 1 : 0;
	for (const part of parts.slice(startIdx)) {
		const next = current.subAgents?.find((sub) => sub.name === part);
		if (!next) return undefined;
		current = next;
	}
	return current;
}

function escapeDotHtml(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

function quoteDotId(id: string): string {
	return `"${id.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

export function renderAgentGraphAsDot(
	rootAgent: BaseAgent,
	options: { darkMode?: boolean; highlights?: Array<[string, string]> } = {},
): string {
	const dark = Boolean(options.darkMode);
	const bg = dark ? "#0F172A" : "#F8FAFC";
	const nodeFill = dark ? "#1E293B" : "#FFFFFF";
	const nodeBorder = dark ? "#475569" : "#94A3B8";
	const nodeText = dark ? "#F8FAFC" : "#0F172A";
	const edgeColor = dark ? "#94A3B8" : "#64748B";
	const highlightColor = "#38BDF8";

	const highlightedNodes = new Set<string>();
	const highlightedEdges = new Set<string>();
	for (const [from, to] of options.highlights ?? []) {
		if (from) highlightedNodes.add(from);
		if (to) highlightedNodes.add(to);
		if (from && to) highlightedEdges.add(`${from}->${to}`);
	}

	const lines: string[] = [
		`digraph ${quoteDotId(rootAgent.name)} {`,
		`  bgcolor="${bg}";`,
		`  pad=0.5;`,
		`  nodesep=0.5;`,
		`  ranksep=0.8;`,
		`  fontname="Helvetica";`,
		`  splines=spline;`,
		`  node [shape=rect, style="rounded,filled", fillcolor="${nodeFill}", color="${nodeBorder}", penwidth=1.5, fontname="Helvetica", fontcolor="${nodeText}", fontsize=12, margin="0.25,0.15"];`,
		`  edge [color="${edgeColor}", penwidth=1.2, fontname="Helvetica", fontcolor="${edgeColor}", fontsize=10, arrowhead=vee, arrowsize=0.7];`,
	];

	const seenNodes = new Set<string>();
	const seenEdges = new Set<string>();

	const addNode = (name: string, kind: "agent" | "tool") => {
		if (seenNodes.has(name)) return;
		seenNodes.add(name);
		const isHi = highlightedNodes.has(name);
		const icon = kind === "tool" ? "🔧" : "✦";
		const iconColor = kind === "tool" ? "#6B7280" : "#42A5F5";
		const style = kind === "tool" ? "rounded,filled,dashed" : "rounded,filled";
		const border = isHi ? highlightColor : nodeBorder;
		const penwidth = isHi ? "2.5" : "1.5";
		const label = `<<FONT COLOR="${iconColor}" POINT-SIZE="14">${icon}</FONT> ${escapeDotHtml(name)}>`;
		lines.push(
			`  ${quoteDotId(name)} [label=${label}, tooltip="${kind}", style="${style}", color="${border}", penwidth=${penwidth}];`,
		);
	};

	const addEdge = (from: string, to: string, isTool: boolean) => {
		const key = `${from}->${to}`;
		if (seenEdges.has(key)) return;
		seenEdges.add(key);
		const isHi = highlightedEdges.has(key);
		const styleAttr = isTool ? ', style="dashed"' : "";
		const color = isHi ? highlightColor : edgeColor;
		const penwidth = isHi ? "2.2" : "1.2";
		lines.push(
			`  ${quoteDotId(from)} -> ${quoteDotId(to)} [color="${color}", penwidth=${penwidth}${styleAttr}];`,
		);
	};

	const walk = (node: SerializedAgentNode) => {
		addNode(node.name, "agent");
		for (const t of node.tools ?? []) {
			addNode(t.name, "tool");
			addEdge(node.name, t.name, true);
		}
		for (const sub of node.sub_agents ?? []) {
			walk(sub);
			addEdge(node.name, sub.name, false);
		}
	};

	walk(serializeAgentInfo(rootAgent));
	lines.push("}");
	return lines.join("\n");
}

// ---------------------------------------------------------------------------
// ADK Visual Agent Builder Store (YAML <-> workspace/{agents,workflows}/*.md)
// ---------------------------------------------------------------------------

interface BuilderAgentYaml {
	name?: string;
	agent_class?: string;
	model?: string;
	description?: string;
	instruction?: string;
	max_iterations?: number;
	sub_agents?: Array<{ config_path?: string } | string>;
	tools?: Array<{ name?: string; args?: Record<string, unknown> }>;
}

/** A multipart file part, from either Bun's or undici's FormData. */
function isUploadedFile(
	value: unknown,
): value is { name: string; text(): Promise<string> } {
	return (
		typeof value === "object" &&
		value !== null &&
		"name" in value &&
		typeof value.name === "string" &&
		"text" in value &&
		typeof value.text === "function"
	);
}

function normalizeBuilderFilename(appName: string, rawPath: string): string | null {
	let clean = rawPath.replace(/\\/g, "/").trim();
	while (clean.startsWith("./")) clean = clean.slice(2);
	while (clean.startsWith("/")) clean = clean.slice(1);
	if (clean.startsWith(`${appName}/`)) {
		clean = clean.slice(appName.length + 1);
	}
	if (!clean || clean.includes("..") || clean.includes("/")) {
		return null;
	}
	return clean;
}

function extractSubAgentName(entry: { config_path?: string } | string): string | null {
	if (typeof entry === "string") {
		return (
			entry
				.replace(/^\.\//, "")
				.replace(/\.ya?ml$/i, "")
				.trim() || null
		);
	}
	if (entry && typeof entry === "object" && typeof entry.config_path === "string") {
		return (
			entry.config_path
				.replace(/^\.\//, "")
				.replace(/\.ya?ml$/i, "")
				.trim() || null
		);
	}
	return null;
}

/** Re-applies existing step settings (notes, permissions, skills) to a builder step order. */
function mergeStepSettings(names: string[], existingSteps: unknown): WorkflowStepRef[] {
	const pool = normalizeWorkflowSteps(existingSteps);
	const merged: WorkflowStep[] = names.map((agent) => {
		const i = pool.findIndex((s) => s.agent === agent);
		return i >= 0 ? pool.splice(i, 1)[0] : emptyWorkflowStep(agent);
	});
	return serializeWorkflowSteps(merged);
}

function workflowTypeToAgentClass(wfType?: string): string {
	switch ((wfType || "sequential").toLowerCase()) {
		case "parallel":
			return "ParallelAgent";
		case "loop":
			return "LoopAgent";
		default:
			return "SequentialAgent";
	}
}

function agentClassToWorkflowType(
	agentClass?: string,
): "sequential" | "parallel" | "loop" | null {
	switch (agentClass) {
		case "SequentialAgent":
			return "sequential";
		case "ParallelAgent":
			return "parallel";
		case "LoopAgent":
			return "loop";
		default:
			return null;
	}
}

function serializeMarkdownDocument(
	frontmatter: Record<string, unknown>,
	body: string,
): string {
	const cleanFm: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(frontmatter)) {
		if (v === undefined) continue;
		cleanFm[k] = v;
	}
	const yamlStr = YAML.stringify(cleanFm).trimEnd();
	const trimmedBody = body.trim();
	return trimmedBody
		? `---\n${yamlStr}\n---\n\n${trimmedBody}\n`
		: `---\n${yamlStr}\n---\n`;
}

export class AdkBuilderStore {
	// appName -> Map<filename (e.g. "root_agent.yaml", "sub.yaml"), yamlText>
	private readonly drafts = new Map<string, Map<string, string>>();

	listApps(loader: WorkspaceLoader): string[] {
		const base = loader.listAgents();
		const seen = new Set(base);
		for (const draftApp of this.drafts.keys()) {
			if (!seen.has(draftApp)) {
				base.push(draftApp);
				seen.add(draftApp);
			}
		}
		return base;
	}

	hasDraft(appName: string): boolean {
		return this.drafts.has(appName);
	}

	cancel(appName: string): void {
		this.drafts.delete(appName);
	}

	getBuilderYaml(
		loader: WorkspaceLoader,
		appName: string,
		opts: { tmp?: boolean; filePath?: string } = {},
	): string | null {
		const filename = opts.filePath
			? normalizeBuilderFilename(appName, opts.filePath)
			: "root_agent.yaml";
		if (!filename) return null;

		if (filename === "plugins.yaml") {
			return this.drafts.get(appName)?.get("plugins.yaml") ?? "";
		}

		const draftMap = this.drafts.get(appName);
		if (draftMap && (opts.tmp || !loader.listAgents().includes(appName))) {
			const fromDraft = draftMap.get(filename);
			if (fromDraft !== undefined) return fromDraft;
		}

		const targetName =
			filename === "root_agent.yaml" ? appName : filename.replace(/\.ya?ml$/i, "");

		const agentSpec = loader.getAgentSpec(targetName);
		if (agentSpec) {
			// Omit auto-injected built-in memory/artifact tools so parent cards stay compact
			// and don't vertically overlap child nodes (which ADK Builder places at y + 300).
			const doc: BuilderAgentYaml = {
				name: agentSpec.name || targetName,
				agent_class: "LlmAgent",
				model: agentSpec.model || loader.getResolvedModelName(targetName),
				description: agentSpec.description || "",
				instruction: agentSpec.body || "",
				sub_agents: (agentSpec.sub_agents ?? []).map((sub) => ({
					config_path: `./${sub}.yaml`,
				})),
				tools: [],
			};

			return YAML.stringify(doc);
		}

		const wfSpec = loader.getWorkflowSpec(targetName);
		if (wfSpec) {
			const agentClass = workflowTypeToAgentClass(wfSpec.type);
			const doc: BuilderAgentYaml = {
				name: wfSpec.name || targetName,
				agent_class: agentClass,
				description: wfSpec.description || "",
				sub_agents: workflowStepNames(wfSpec.steps).map((step) => ({
					config_path: `./${step}.yaml`,
				})),
			};
			if (agentClass === "LoopAgent" && wfSpec.max_iterations) {
				doc.max_iterations = wfSpec.max_iterations;
			}
			return YAML.stringify(doc);
		}

		return null;
	}

	async saveFromFormData(
		loader: WorkspaceLoader,
		appName: string,
		// Structural so both Bun's and undici's (@types/node) FormData fit.
		formData: { entries(): Iterable<[string, unknown]> },
		tmp: boolean,
	): Promise<{ saved: string[] }> {
		const uploads: [string, Promise<string>][] = [];
		for (const [, value] of formData.entries()) {
			if (!isUploadedFile(value)) continue;
			const normalized = normalizeBuilderFilename(appName, value.name);
			if (normalized) uploads.push([normalized, value.text()]);
		}
		// Later parts win on a repeated name, as before.
		const files = new Map<string, string>(
			await Promise.all(
				uploads.map(async ([name, text]): Promise<[string, string]> => [
					name,
					await text,
				]),
			),
		);

		if (files.size === 0) {
			throw new Error("no YAML files found in builder save payload");
		}

		if (tmp) {
			this.drafts.set(appName, files);
			return { saved: [...files.keys()] };
		}

		const wsDir = loader.getWorkspaceDir();
		const agentsDir = path.join(wsDir, "agents");
		const workflowsDir = path.join(wsDir, "workflows");
		mkdirSync(agentsDir, { recursive: true });
		mkdirSync(workflowsDir, { recursive: true });

		const written: string[] = [];

		for (const [filename, content] of files.entries()) {
			if (filename === "plugins.yaml") continue;
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- untyped YAML from the ADK builder UI; shape is checked field by field below.
			const parsed = YAML.parse(content) as BuilderAgentYaml | null;
			if (!parsed || typeof parsed !== "object") continue;

			const nodeName = (
				parsed.name ||
				(filename === "root_agent.yaml" ? appName : filename.replace(/\.ya?ml$/i, ""))
			).trim();

			if (!SAFE_NAME_RE.test(nodeName)) {
				throw new Error(`invalid agent name ${JSON.stringify(nodeName)}`);
			}

			const subNames = (parsed.sub_agents ?? [])
				.map(extractSubAgentName)
				.filter((s): s is string => Boolean(s));

			const wfType = agentClassToWorkflowType(parsed.agent_class);
			if (wfType) {
				const outPath = path.join(workflowsDir, `${nodeName}.md`);
				const existing = existsSync(outPath)
					? parseMarkdownFile(outPath)
					: { frontmatter: {}, body: "" };

				const fm: Record<string, unknown> = {
					...existing.frontmatter,
					name: nodeName,
					type: wfType,
					description: parsed.description ?? existing.frontmatter.description ?? "",
					// The builder only knows step order; keep settings from existing steps, matched
					// by agent name in order (so a repeated agent keeps each step's own settings).
					steps: mergeStepSettings(subNames, existing.frontmatter.steps),
				};
				if (wfType === "loop" && parsed.max_iterations && parsed.max_iterations > 0) {
					fm.max_iterations = parsed.max_iterations;
				}
				writeFileSync(outPath, serializeMarkdownDocument(fm, existing.body), "utf8");
				written.push(`workflows/${nodeName}.md`);
			} else {
				const outPath = path.join(agentsDir, `${nodeName}.md`);
				const existing = existsSync(outPath)
					? parseMarkdownFile(outPath)
					: { frontmatter: {}, body: "" };

				const fm: Record<string, unknown> = {
					...existing.frontmatter,
					name: nodeName,
					description: parsed.description ?? existing.frontmatter.description ?? "",
				};
				if (parsed.model && parsed.model.trim()) {
					fm.model = parsed.model.trim();
				}
				if (subNames.length > 0) {
					fm.sub_agents = subNames;
				} else if ("sub_agents" in fm) {
					fm.sub_agents = [];
				}
				const body =
					typeof parsed.instruction === "string" ? parsed.instruction : existing.body;

				writeFileSync(outPath, serializeMarkdownDocument(fm, body), "utf8");
				written.push(`agents/${nodeName}.md`);
			}
		}

		this.drafts.delete(appName);
		loader.forceReload();
		return { saved: written };
	}

	loadAgentOrDraft(loader: WorkspaceLoader, appName: string): BaseAgent {
		const draftMap = this.drafts.get(appName);
		if (draftMap && draftMap.has("root_agent.yaml")) {
			return this.buildDraftTree(loader, appName, "root_agent.yaml", draftMap, new Set());
		}
		return loader.loadAgent(appName);
	}

	private buildDraftTree(
		loader: WorkspaceLoader,
		appName: string,
		filename: string,
		draftMap: Map<string, string>,
		visited: Set<string>,
	): BaseAgent {
		if (visited.has(filename)) {
			throw new Error(`cycle detected in draft builder config: ${filename}`);
		}
		const nextVisited = new Set(visited);
		nextVisited.add(filename);

		const raw = draftMap.get(filename);
		if (!raw) {
			const fallbackName =
				filename === "root_agent.yaml" ? appName : filename.replace(/\.ya?ml$/i, "");
			return loader.loadAgent(fallbackName);
		}

		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- untyped YAML from the ADK builder UI draft; fields are optional.
		const parsed = (YAML.parse(raw) as BuilderAgentYaml) || {};
		const name =
			parsed.name ||
			(filename === "root_agent.yaml" ? appName : filename.replace(/\.ya?ml$/i, ""));

		const subAgents: BaseAgent[] = [];
		for (const entry of parsed.sub_agents ?? []) {
			const subName = extractSubAgentName(entry);
			if (!subName) continue;
			const subFile = `${subName}.yaml`;
			if (draftMap.has(subFile)) {
				subAgents.push(
					this.buildDraftTree(loader, appName, subFile, draftMap, nextVisited),
				);
			} else {
				try {
					subAgents.push(loader.loadAgent(subName));
				} catch {
					// Ignore unresolved sub-agent in draft preview
				}
			}
		}

		const wfType = agentClassToWorkflowType(parsed.agent_class);
		if (wfType === "sequential") {
			return new SequentialAgent({
				name,
				description: parsed.description || "",
				subAgents,
			});
		}
		if (wfType === "parallel") {
			return new ParallelAgent({
				name,
				description: parsed.description || "",
				subAgents,
			});
		}
		if (wfType === "loop") {
			return new LoopAgent({
				name,
				description: parsed.description || "",
				subAgents,
				maxIterations:
					parsed.max_iterations && parsed.max_iterations > 0 ? parsed.max_iterations : 3,
			});
		}

		return new LlmAgent({
			name,
			model: loader.createModelForName(parsed.model),
			description: parsed.description || "",
			instruction: parsed.instruction || "",
			subAgents,
		});
	}
}

export function isBaseAgentLike(v: unknown): v is BaseAgent {
	return isBaseAgent(v);
}
