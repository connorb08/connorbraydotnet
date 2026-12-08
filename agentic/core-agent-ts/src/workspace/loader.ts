import type { ArtifactStore } from "../artifacts/store.ts";
import type { Config } from "../config/config.ts";
import type { HybridMemoryStore } from "../memory/store.ts";
import type { AgentSpec, SkillSpec, WorkflowSpec } from "./types.ts";
import { createScopedMCPToolset } from "../agents/mcp_transport.ts";
import { createModel } from "../llm/openai.ts";
import { defaultNameFromFile, parseMarkdownFile } from "./parser.ts";
import {
	buildAgentAbility,
	builtinAccessLevelFromAbility,
	checkAgentPermission,
	createToolGuard,
	resolveAgentGatewayToken,
} from "@agent-stack/auth";
import {
	McpResource,
	loadProviders,
	loadResourceRegistry,
	normalizeWorkflowSteps,
	resolveModelForAgent,
	type FallbackLLMConfig,
	type ProvidersFile,
	type ResolvedModel,
	type Resource,
} from "@agent-stack/resources";
import {
	EncryptedVault,
	EnvSecretsProvider,
	type SecretsProvider,
} from "@agent-stack/secrets";
import {
	LlmAgent,
	LoopAgent,
	ParallelAgent,
	SequentialAgent,
	type BaseAgent,
	type BaseLlm,
	type BaseToolset,
	type SingleBeforeToolCallback,
	type ToolUnion,
} from "@google/adk";
import crypto from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

interface ScannedFiles {
	resourcesFile: string;
	providersFile: string;
	soulFile: string;
	memoryFile: string;
	skillFiles: string[];
	agentFiles: string[];
	workflowFiles: string[];
}

/**
 * Dynamically loads resources.yaml, providers.yaml, SOUL.md, MEMORY.md,
 * agents/*.md, skills/*.md, and workflows/*.md into ADK agents and hot-reloads on edit.
 * Enforces permissions using the shared `@agent-stack/auth` CASL ability engine.
 */
export class WorkspaceLoader {
	private readonly cfg: Config;
	private readonly memStore: HybridMemoryStore | null;
	private readonly artStore: ArtifactStore | null;
	private readonly secrets: SecretsProvider;

	private fingerprint = "";
	private agents = new Map<string, BaseAgent>();
	private agentSpecs: Record<string, AgentSpec> = {};
	private workflowSpecs: Record<string, WorkflowSpec> = {};
	private resolvedModelNames = new Map<string, string>();
	private order: string[] = [];
	private rootName = "";

	private models = new Map<string, BaseLlm>();
	private toolsets = new Map<string, BaseToolset>();

	constructor(
		cfg: Config,
		memStore: HybridMemoryStore | null,
		artStore: ArtifactStore | null,
		secrets?: SecretsProvider,
	) {
		this.cfg = cfg;
		this.memStore = memStore;
		this.artStore = artStore;
		this.secrets =
			secrets ??
			(process.env.VAULT_PATH && existsSync(process.env.VAULT_PATH)
				? new EncryptedVault({
						vaultPath: process.env.VAULT_PATH,
						masterKey:
							process.env.VAULT_MASTER_KEY || "local-dev-vault-master-key-change-me",
					})
				: new EnvSecretsProvider());
		this.reloadIfChanged();
	}

	/** Releases any underlying MCP toolset connections. */
	async close(): Promise<void> {
		const closing: Promise<void>[] = [];
		for (const ts of this.toolsets.values()) {
			closing.push(ts.close().catch(() => undefined));
		}
		await Promise.all(closing);
		this.toolsets.clear();
	}

	listAgents(): string[] {
		try {
			this.reloadIfChanged();
		} catch (err) {
			console.warn(
				`[workspace] WARN: hot-reload failed (keeping previous registry): ${err instanceof Error ? err.message : String(err)}`,
			);
		}
		return [...this.order];
	}

	loadAgent(name: string): BaseAgent {
		try {
			this.reloadIfChanged();
		} catch (err) {
			console.warn(
				`[workspace] WARN: hot-reload failed (keeping previous registry): ${err instanceof Error ? err.message : String(err)}`,
			);
		}
		const agent = this.agents.get(name);
		if (!agent) {
			throw new Error(
				`agent ${JSON.stringify(name)} not found in workspace ${this.cfg.workspaceDir} (available: ${this.order.join(", ")})`,
			);
		}
		return agent;
	}

	rootAgent(): BaseAgent | undefined {
		try {
			this.reloadIfChanged();
		} catch (err) {
			console.warn(
				`[workspace] WARN: hot-reload failed (keeping previous registry): ${err instanceof Error ? err.message : String(err)}`,
			);
		}
		return this.agents.get(this.rootName);
	}

	rootAgentName(): string {
		return this.rootName;
	}

	getWorkspaceDir(): string {
		return this.cfg.workspaceDir;
	}

	getDefaultModel(): string {
		return this.cfg.llmModel;
	}

	getAgentSpec(name: string): AgentSpec | undefined {
		try {
			this.reloadIfChanged();
		} catch {
			// Keep previous specs if reload fails
		}
		return this.agentSpecs[name];
	}

	getWorkflowSpec(name: string): WorkflowSpec | undefined {
		try {
			this.reloadIfChanged();
		} catch {
			// Keep previous specs if reload fails
		}
		return this.workflowSpecs[name];
	}

	getResolvedModelName(name: string): string {
		return this.resolvedModelNames.get(name) || this.cfg.llmModel;
	}

	createModelForName(modelName?: string): BaseLlm {
		const resolved: ResolvedModel = {
			providerName: this.cfg.llmProvider,
			providerType: this.cfg.llmProvider === "gemini" ? "gemini" : "openai",
			baseURL: this.cfg.llmBaseUrl,
			apiKey: this.cfg.llmApiKey,
			modelName: modelName && modelName.trim() ? modelName.trim() : this.cfg.llmModel,
		};
		return this.getOrCreateModel(resolved);
	}

	forceReload(): void {
		this.fingerprint = "";
		this.reloadIfChanged();
	}

	private fallbackLLMConfig(): FallbackLLMConfig {
		return {
			llmProvider: this.cfg.llmProvider,
			llmBaseURL: this.cfg.llmBaseUrl,
			llmAPIKey: this.cfg.llmApiKey,
			llmModel: this.cfg.llmModel,
		};
	}

	private reloadIfChanged(): void {
		const { fingerprint, files } = scanWorkspace(this.cfg.workspaceDir);
		if (fingerprint === this.fingerprint && this.agents.size > 0) {
			return;
		}
		this.rebuild(fingerprint, files);
	}

	private rebuild(fp: string, sf: ScannedFiles): void {
		const registry = loadResourceRegistry(sf.resourcesFile);
		const providersFile = loadProviders(sf.providersFile, this.fallbackLLMConfig());

		const soulText = sf.soulFile ? parseMarkdownFile(sf.soulFile).body : "";
		const memoryText = sf.memoryFile ? parseMarkdownFile(sf.memoryFile).body : "";

		const skills: Record<string, SkillSpec> = {};
		for (const filePath of sf.skillFiles) {
			const { frontmatter, body } = parseMarkdownFile<SkillSpec>(filePath);
			const name = frontmatter.name || defaultNameFromFile(filePath);
			skills[name] = {
				...frontmatter,
				name,
				body,
			};
		}

		const agentSpecs: Record<string, AgentSpec> = {};
		for (const filePath of sf.agentFiles) {
			const { frontmatter, body } = parseMarkdownFile<AgentSpec>(filePath);
			const name = frontmatter.name || defaultNameFromFile(filePath);
			agentSpecs[name] = {
				...frontmatter,
				name,
				body,
			};
		}

		const workflowSpecs: Record<string, WorkflowSpec> = {};
		for (const filePath of sf.workflowFiles) {
			const { frontmatter, body } = parseMarkdownFile<WorkflowSpec>(filePath);
			const name = frontmatter.name || defaultNameFromFile(filePath);
			workflowSpecs[name] = {
				...frontmatter,
				name,
				type: frontmatter.type || "sequential",
				body,
			};
		}

		if (Object.keys(agentSpecs).length === 0 && Object.keys(workflowSpecs).length === 0) {
			throw new Error(
				`no agents or workflows found under ${this.cfg.workspaceDir}/{agents,workflows}/*.md`,
			);
		}

		const built = new Map<string, BaseAgent>();
		const order: string[] = [];
		let rootName = "";

		const agentNames = Object.keys(agentSpecs).toSorted();
		for (const name of agentNames) {
			const a = this.buildNode(
				name,
				registry,
				providersFile,
				soulText,
				memoryText,
				skills,
				agentSpecs,
				workflowSpecs,
				[],
				undefined,
				new Set(),
			);
			built.set(name, a);
			order.push(name);
			if (agentSpecs[name].default && !rootName) {
				rootName = name;
			}
		}

		const workflowNames = Object.keys(workflowSpecs).toSorted();
		for (const name of workflowNames) {
			if (built.has(name)) {
				throw new Error(
					`duplicate name ${JSON.stringify(name)} defined in both agents/ and workflows/`,
				);
			}
			const w = this.buildNode(
				name,
				registry,
				providersFile,
				soulText,
				memoryText,
				skills,
				agentSpecs,
				workflowSpecs,
				[],
				undefined,
				new Set(),
			);
			built.set(name, w);
			order.push(name);
			if (workflowSpecs[name].default && !rootName) {
				rootName = name;
			}
		}

		if (!rootName) {
			rootName = built.has("coordinator") ? "coordinator" : order[0];
		}

		order.sort((a, b) => {
			if (a === rootName) return -1;
			if (b === rootName) return 1;
			return a.localeCompare(b);
		});

		this.agents = built;
		this.agentSpecs = agentSpecs;
		this.workflowSpecs = workflowSpecs;
		this.order = order;
		this.rootName = rootName;
		this.fingerprint = fp;

		console.log(
			`[workspace] Loaded ${registry.size} resource(s), ${Object.keys(providersFile.providers).length} provider(s), ${agentNames.length} agent(s), ${workflowNames.length} workflow(s), ${Object.keys(skills).length} skill(s) from ${this.cfg.workspaceDir} (default=${rootName}, entries=[${order.join(", ")}])`,
		);
	}

	private buildNode(
		name: string,
		registry: Map<string, Resource>,
		providersFile: ProvidersFile,
		soulText: string,
		memoryText: string,
		skills: Record<string, SkillSpec>,
		agentSpecs: Record<string, AgentSpec>,
		workflowSpecs: Record<string, WorkflowSpec>,
		inheritedPerms: string[],
		workflowOverride: { provider?: string; model?: string } | undefined,
		visited: Set<string>,
		stepCtx: StepContext = EMPTY_STEP_CONTEXT,
	): BaseAgent {
		if (visited.has(name)) {
			throw new Error(`cycle detected involving ${JSON.stringify(name)}`);
		}
		const nextVisited = new Set(visited);
		nextVisited.add(name);

		if (name in agentSpecs) {
			return this.buildLLMAgent(
				agentSpecs[name],
				registry,
				providersFile,
				soulText,
				memoryText,
				skills,
				agentSpecs,
				workflowSpecs,
				inheritedPerms,
				workflowOverride,
				nextVisited,
				stepCtx,
			);
		}
		if (name in workflowSpecs) {
			return this.buildWorkflow(
				workflowSpecs[name],
				registry,
				providersFile,
				soulText,
				memoryText,
				skills,
				agentSpecs,
				workflowSpecs,
				inheritedPerms,
				workflowOverride,
				nextVisited,
				stepCtx,
			);
		}
		throw new Error(`referenced agent/workflow ${JSON.stringify(name)} not found`);
	}

	private buildLLMAgent(
		baseSpec: AgentSpec,
		registry: Map<string, Resource>,
		providersFile: ProvidersFile,
		soulText: string,
		memoryText: string,
		skills: Record<string, SkillSpec>,
		agentSpecs: Record<string, AgentSpec>,
		workflowSpecs: Record<string, WorkflowSpec>,
		inheritedPerms: string[],
		workflowOverride: { provider?: string; model?: string } | undefined,
		visited: Set<string>,
		stepCtx: StepContext = EMPTY_STEP_CONTEXT,
	): BaseAgent {
		const agentName = baseSpec.name ?? "agent";
		// Step-scoped skills from enclosing workflows extend this agent's own skills (and so
		// its instructions, model cascade and permissions) for this placement only.
		const spec: AgentSpec =
			stepCtx.skills.length > 0
				? {
						...baseSpec,
						skills: [...new Set([...(baseSpec.skills ?? []), ...stepCtx.skills])],
					}
				: baseSpec;

		// Multi-LLM provider & model cascade: workflow -> agent -> skill -> providers.yaml -> env
		const resolvedModel = resolveModelForAgent({
			spec,
			skills,
			wfProvider: workflowOverride?.provider,
			wfModel: workflowOverride?.model,
			providers: providersFile,
			fallback: this.fallbackLLMConfig(),
			secrets: this.secrets,
		});
		const llmModel = this.getOrCreateModel(resolvedModel);
		this.resolvedModelNames.set(agentName, resolvedModel.modelName);

		// Full CASL ability resolution (supports priority escalation & explicit `!resource:role` denies)
		const abilityCtx = buildAgentAbility({
			agent: spec,
			skills,
			inheritedPermissions: inheritedPerms,
			registry,
			secrets: this.secrets,
			strict: true,
		});

		const hasPermittedMcp = abilityCtx.grants.some((g) => {
			const res = registry.get(g.resourceId);
			if (!(res instanceof McpResource)) return false;
			if (g.tools.includes("*")) {
				return checkAgentPermission(abilityCtx, "invoke", g.resourceId).allowed;
			}
			return g.tools.some(
				(tool) => checkAgentPermission(abilityCtx, "invoke", g.resourceId, tool).allowed,
			);
		});

		const tools: ToolUnion[] = [];
		let beforeToolCallback: SingleBeforeToolCallback | undefined;

		if (spec.mcp_token_env || spec.mcp_url || hasPermittedMcp) {
			const gatewayUrl = spec.mcp_url || this.cfg.mcpGatewayUrl;
			const token = resolveAgentGatewayToken(
				spec,
				this.secrets,
				this.cfg.agentTokenSecret,
			);
			const ts = this.getOrCreateToolset(gatewayUrl, token);
			tools.push(ts);

			// agentgateway enforces tool allow/deny lists; argument constraints
			// (allowed_args / denied_args) are enforced here before the call is sent.
			const guard = createToolGuard(abilityCtx, registry);
			beforeToolCallback = ({ tool, args }) => {
				const decision = guard(tool.name, args);
				if (decision.allowed) return undefined;
				console.warn(`[auth] ${agentName}: ${decision.reason}`);
				return { error: decision.reason };
			};
		}

		// Built-in memory and artifact tools are disabled by default until their
		// dedicated permission model is implemented.
		const memoryToolsEnabled = process.env.ENABLE_BUILTIN_MEMORY_TOOLS === "true";
		const artifactToolsEnabled = process.env.ENABLE_BUILTIN_ARTIFACT_TOOLS === "true";

		if (this.memStore && memoryToolsEnabled) {
			const memLevel = builtinAccessLevelFromAbility(abilityCtx.ability, "memory");
			if (memLevel !== "none") {
				tools.push(...this.memStore.tools(memLevel));
			}
		}

		if (this.artStore && artifactToolsEnabled) {
			const artLevel = builtinAccessLevelFromAbility(abilityCtx.ability, "artifacts");
			if (artLevel !== "none") {
				tools.push(...this.artStore.tools(artLevel));
			}
		}

		const subAgents: BaseAgent[] = [];
		for (const subName of spec.sub_agents ?? []) {
			const sub = this.buildNode(
				subName,
				registry,
				providersFile,
				soulText,
				memoryText,
				skills,
				agentSpecs,
				workflowSpecs,
				inheritedPerms,
				workflowOverride,
				visited,
			);
			subAgents.push(sub);
		}

		const includeMem = spec.include_memory === undefined || spec.include_memory;
		const effectiveMem = includeMem ? memoryText : "";
		const instruction = composeInstruction(
			soulText,
			effectiveMem,
			spec.body,
			spec.skills ?? [],
			skills,
			stepCtx.notes,
		);

		return new LlmAgent({
			name: agentName,
			model: llmModel,
			description: spec.description ?? "",
			instruction,
			tools,
			subAgents,
			...(beforeToolCallback ? { beforeToolCallback } : {}),
		});
	}

	private buildWorkflow(
		spec: WorkflowSpec,
		registry: Map<string, Resource>,
		providersFile: ProvidersFile,
		soulText: string,
		memoryText: string,
		skills: Record<string, SkillSpec>,
		agentSpecs: Record<string, AgentSpec>,
		workflowSpecs: Record<string, WorkflowSpec>,
		inheritedPerms: string[],
		workflowOverride: { provider?: string; model?: string } | undefined,
		visited: Set<string>,
		stepCtx: StepContext = EMPTY_STEP_CONTEXT,
	): BaseAgent {
		const wfName = spec.name ?? "workflow";
		const steps = normalizeWorkflowSteps(spec.steps);
		if (steps.length === 0) {
			throw new Error(
				`workflow ${JSON.stringify(wfName)} must specify at least one entry in steps`,
			);
		}

		const combinedPerms = [...inheritedPerms, ...(spec.permissions ?? [])];
		const nextOverride = {
			provider: spec.provider || workflowOverride?.provider,
			model: spec.model || workflowOverride?.model,
		};

		const subAgents: BaseAgent[] = [];
		for (const [idx, stepDef] of steps.entries()) {
			// Step-scoped notes, skills and permissions apply to this step's agent (or, for a
			// nested workflow, to every agent inside it) only within this workflow.
			const childCtx: StepContext = {
				notes: stepDef.notes
					? [
							...stepCtx.notes,
							{
								workflow: wfName,
								agent: stepDef.agent,
								index: idx + 1,
								total: steps.length,
								notes: stepDef.notes,
							},
						]
					: stepCtx.notes,
				skills: [...stepCtx.skills, ...stepDef.skills],
			};
			const step = this.buildNode(
				stepDef.agent,
				registry,
				providersFile,
				soulText,
				memoryText,
				skills,
				agentSpecs,
				workflowSpecs,
				[...combinedPerms, ...stepDef.permissions],
				nextOverride,
				visited,
				childCtx,
			);
			subAgents.push(step);
		}

		const baseCfg = {
			name: wfName,
			description: spec.description ?? "",
			subAgents,
		};

		switch ((spec.type ?? "sequential").toLowerCase()) {
			case "sequential":
			case "":
				return new SequentialAgent(baseCfg);
			case "parallel":
				return new ParallelAgent(baseCfg);
			case "loop": {
				const maxIterations =
					spec.max_iterations && spec.max_iterations > 0 ? spec.max_iterations : 3;
				return new LoopAgent({
					...baseCfg,
					maxIterations,
				});
			}
			default:
				throw new Error(
					`unsupported workflow type ${JSON.stringify(spec.type)} (expected sequential, parallel, or loop)`,
				);
		}
	}

	private getOrCreateModel(resolved: ResolvedModel): BaseLlm {
		const key = `${resolved.providerName}|${resolved.providerType}|${resolved.baseURL}|${resolved.modelName}`;
		const existing = this.models.get(key);
		if (existing) return existing;
		const model = createModel({
			...this.cfg,
			llmProvider: resolved.providerType === "gemini" ? "gemini" : "openai",
			llmBaseUrl: resolved.baseURL,
			llmApiKey: resolved.apiKey,
			llmModel: resolved.modelName,
		});
		this.models.set(key, model);
		return model;
	}

	private getOrCreateToolset(gatewayUrl: string, token: string): BaseToolset {
		const key = `${gatewayUrl}|${token}`;
		const existing = this.toolsets.get(key);
		if (existing) return existing;
		const ts = createScopedMCPToolset(gatewayUrl, token, this.cfg.httpTimeoutMs);
		this.toolsets.set(key, ts);
		return ts;
	}
}

function scanWorkspace(root: string): { fingerprint: string; files: ScannedFiles } {
	const sf: ScannedFiles = {
		resourcesFile: "",
		providersFile: "",
		soulFile: "",
		memoryFile: "",
		skillFiles: [],
		agentFiles: [],
		workflowFiles: [],
	};

	const hash = crypto.createHash("sha256");
	const hashFile = (filePath: string) => {
		const data = readFileSync(filePath);
		hash.update(filePath);
		hash.update("\0");
		hash.update(data);
		hash.update("\0");
	};

	const rootFiles: Array<
		[string, "resourcesFile" | "providersFile" | "soulFile" | "memoryFile"]
	> = [
		["resources.yaml", "resourcesFile"],
		["providers.yaml", "providersFile"],
		["SOUL.md", "soulFile"],
		["MEMORY.md", "memoryFile"],
	];

	for (const [name, key] of rootFiles) {
		const p = path.join(root, name);
		if (existsSync(p) && statSync(p).isFile()) {
			sf[key] = p;
			hashFile(p);
		}
	}

	const listMd = (sub: string): string[] => {
		const dir = path.join(root, sub);
		if (!existsSync(dir)) return [];
		const entries = readdirSync(dir);
		const paths: string[] = [];
		for (const name of entries) {
			if (name.startsWith(".") || !name.toLowerCase().endsWith(".md")) continue;
			const full = path.join(dir, name);
			try {
				if (statSync(full).isFile()) {
					paths.push(full);
				}
			} catch {
				continue;
			}
		}
		paths.sort();
		for (const p of paths) {
			hashFile(p);
		}
		return paths;
	};

	sf.skillFiles = listMd("skills");
	sf.agentFiles = listMd("agents");
	sf.workflowFiles = listMd("workflows");

	return {
		fingerprint: hash.digest("hex"),
		files: sf,
	};
}

/** Settings inherited from enclosing workflow steps (`steps[].notes` / `steps[].skills`). */
interface StepContext {
	notes: WorkflowStepNote[];
	skills: string[];
}

const EMPTY_STEP_CONTEXT: StepContext = { notes: [], skills: [] };

/** Step-specific notes / runbook from an enclosing workflow's `steps[].notes`. */
export interface WorkflowStepNote {
	workflow: string;
	agent: string;
	/** 1-based position of the step within its workflow. */
	index: number;
	total: number;
	notes: string;
}

export function composeInstruction(
	soulText: string,
	memoryText: string,
	agentBody: string,
	skillNames: string[],
	skills: Record<string, SkillSpec>,
	stepNotes: WorkflowStepNote[] = [],
): string {
	const sections: string[] = [];
	if (soulText.trim()) sections.push(soulText.trim());
	if (memoryText.trim()) sections.push(memoryText.trim());
	if (agentBody.trim()) sections.push(agentBody.trim());

	for (const skillName of skillNames) {
		const skill = skills[skillName];
		if (!skill) {
			console.warn(
				`[workspace] WARN: referenced skill ${JSON.stringify(skillName)} not found in skills/`,
			);
			continue;
		}
		if (skill.body.trim()) {
			sections.push(skill.body.trim());
		}
	}

	for (const note of stepNotes) {
		if (!note.notes.trim()) continue;
		sections.push(
			`## Workflow step notes: ${note.workflow} (step ${note.index} of ${note.total}: ${note.agent})\n\n${note.notes.trim()}`,
		);
	}
	return sections.join("\n\n---\n\n");
}
