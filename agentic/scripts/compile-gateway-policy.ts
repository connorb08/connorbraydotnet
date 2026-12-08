#!/usr/bin/env bun
import { compileGatewayPolicy } from "../packages/auth/src/index";
import {
	loadProviders,
	loadResourceRegistry,
	parseFrontmatter,
	type AgentSpec,
	type SkillSpec,
	type WorkflowSpec,
} from "../packages/resources/src/index";
import { EnvSecretsProvider } from "../packages/secrets/src/index";
import fs from "node:fs";
import path from "node:path";

const repoRoot = path.resolve(import.meta.dir, "..");
const workspaceDir = process.env.WORKSPACE_DIR || path.join(repoRoot, "workspace");
const outputPath =
	process.env.GATEWAY_CONFIG_OUT ||
	path.join(repoRoot, "gateway", "agentgateway-config.yaml");

function loadMarkdownDir<T extends { name?: string; body: string }>(dir: string): T[] {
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
			// frontmatter is a fresh object per file, so it can be extended in place.
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- YAML boundary: frontmatter shape is the caller-declared T; fields are validated by consumers.
			return Object.assign(frontmatter, { name, body }) as T;
		});
}

const registry = loadResourceRegistry(path.join(workspaceDir, "resources.yaml"));
const providers = loadProviders(path.join(workspaceDir, "providers.yaml"), {
	llmProvider: process.env.LLM_PROVIDER || "openai",
	llmBaseURL: process.env.LLM_BASE_URL || "https://openrouter.ai/api/v1",
	llmAPIKey: process.env.LLM_API_KEY || "",
	llmModel: process.env.LLM_MODEL || "deepseek/deepseek-v4.1-flash-1017",
});

const agents = loadMarkdownDir<AgentSpec>(path.join(workspaceDir, "agents"));
const skillsArr = loadMarkdownDir<SkillSpec>(path.join(workspaceDir, "skills"));
const skills: Record<string, SkillSpec> = {};
for (const s of skillsArr) {
	if (s.name) skills[s.name] = s;
}
const workflows = loadMarkdownDir<WorkflowSpec>(path.join(workspaceDir, "workflows"));

const result = compileGatewayPolicy({
	registry,
	providers,
	agents,
	skills,
	workflows,
	secrets: new EnvSecretsProvider(),
});

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, result.yaml, "utf8");

console.log(
	`[compile-policy] Compiled ${result.targetCount} MCP target(s) and ${result.ruleCount} fail-closed CASL/CEL rule(s) -> ${path.relative(repoRoot, outputPath)}`,
);
