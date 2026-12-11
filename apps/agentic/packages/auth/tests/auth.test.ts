import {
	buildAgentAbility,
	builtinAccessLevelFromAbility,
	checkAgentPermission,
	compileGatewayPolicy,
} from "../src/index.ts";
import {
	BUILTIN_RESOURCE_SPECS,
	McpResource,
	buildResourceRegistryFromSpecs,
	resolveModelForAgent,
	type ProvidersFile,
	type ResourceSpec,
} from "@agent-stack/resources";
import { EncryptedVault, EnvSecretsProvider, maskSecret } from "@agent-stack/secrets";
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
	const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
	tempDirs.push(dir);
	return dir;
}

afterEach(() => {
	while (tempDirs.length > 0) {
		rmSync(tempDirs.pop()!, { recursive: true, force: true });
	}
});

describe("@agent-stack/secrets", () => {
	test("encrypts and decrypts secrets with AES-256-GCM and masks summaries", async () => {
		const dir = makeTempDir("vault-test-");
		const vault = new EncryptedVault({
			vaultPath: path.join(dir, "secrets.enc.json"),
			masterKey: "unit-test-master-key-123",
		});

		await vault.setSecret({
			key: "OPENAI_API_KEY",
			value: "sk-proj-supersecret9876",
			scope: "llm",
			description: "Test key",
		});

		expect(vault.resolveSecret("OPENAI_API_KEY")).toBe("sk-proj-supersecret9876");
		expect(vault.getSecretStatus("OPENAI_API_KEY")).toEqual({
			configured: true,
			source: "vault",
		});

		const list = vault.listSecrets();
		expect(list).toHaveLength(1);
		expect(list[0].maskedValue).toBe(maskSecret("sk-proj-supersecret9876"));
		expect(list[0].maskedValue).not.toContain("supersecret");
	});
});

describe("@agent-stack/resources & @agent-stack/auth", () => {
	const specs: Record<string, ResourceSpec> = {
		...structuredClone(BUILTIN_RESOURCE_SPECS),
		list: {
			type: "mcp",
			url: "http://list-mcp.agent-stack.svc.cluster.local:3002/mcp",
			roles: {
				read: {
					priority: 10,
					auth_header: "X-List-Secret",
					auth_value: "${LIST_READ_KEY}",
					tools: ["read_list"],
				},
				write: {
					priority: 20,
					inherits: ["read"],
					auth_header: "X-List-Secret",
					auth_value: "${LIST_WRITE_KEY}",
					tools: ["add_item"],
				},
			},
		},
		todo: {
			type: "mcp",
			url: "https://todo.example.com/api/v2/mcp",
			roles: {
				write: {
					priority: 20,
					auth_header: "Authorization",
					auth_value: "Bearer ${TODO_API_KEY}",
					tools: ["*"],
				},
			},
		},
	};

	test("splits per-role MCP targets and strips inbound Authorization for custom headers", () => {
		const registry = buildResourceRegistryFromSpecs(specs);
		const listRes = registry.get("list");
		const todoRes = registry.get("todo");

		expect(listRes).toBeInstanceOf(McpResource);
		expect(todoRes).toBeInstanceOf(McpResource);
		if (!(listRes instanceof McpResource) || !(todoRes instanceof McpResource)) {
			throw new Error("expected list and todo to be McpResource");
		}

		const listTargets = listRes.toGatewayTargets();
		expect(listTargets.map((t) => t.name).toSorted()).toEqual([
			"list-read",
			"list-write",
		]);
		expect(listTargets.every((t) => t.stripInboundAuth)).toBe(true);

		const todoTargets = todoRes.toGatewayTargets();
		expect(todoTargets.map((t) => t.name)).toEqual(["todo"]);
		expect(todoTargets[0].stripInboundAuth).toBe(false);
	});

	test("escalates roles from skill+agent and enforces explicit CASL !resource:role denies", () => {
		const registry = buildResourceRegistryFromSpecs(specs);
		const secrets = new EnvSecretsProvider();

		const ctx = buildAgentAbility({
			agent: {
				name: "worker",
				skills: ["list_reader"],
				permissions: ["list:write", "memory:write", "!memory:write"],
				body: "",
			},
			skills: {
				list_reader: {
					name: "list_reader",
					permissions: ["list:read", "memory:read"],
					body: "",
				},
			},
			registry,
			secrets,
		});

		expect(checkAgentPermission(ctx, "invoke", "list", "read_list").allowed).toBe(true);
		expect(checkAgentPermission(ctx, "invoke", "list", "add_item").allowed).toBe(true);
		expect(checkAgentPermission(ctx, "invoke", "list", "delete_all").allowed).toBe(false);

		// Explicit `!memory:write` must override `memory:write`
		expect(ctx.ability.can("write", "memory")).toBe(false);
		expect(builtinAccessLevelFromAbility(ctx.ability, "memory")).toBe("none");
	});

	test("compiles fail-closed agentgateway YAML with inbound auth stripping and denies", () => {
		const registry = buildResourceRegistryFromSpecs(specs);
		const secrets = new EnvSecretsProvider();
		const providers: ProvidersFile = {
			default_provider: "openrouter",
			providers: {
				openrouter: {
					type: "openai",
					base_url: "https://openrouter.ai/api/v1",
					api_key_secret: "OPENROUTER_API_KEY",
					default_model: "deepseek/deepseek-v4.1-flash-1017",
				},
			},
		};

		const compiled = compileGatewayPolicy({
			registry,
			providers,
			agents: [
				{
					name: "reader",
					permissions: ["list:read"],
					body: "",
				},
				{
					name: "blocked",
					permissions: ["list:write", "!list:write"],
					body: "",
				},
			],
			skills: {},
			workflows: [],
			secrets,
		});

		expect(compiled.targetCount).toBe(3); // list-read, list-write, todo
		expect(compiled.ruleCount).toBe(1); // blocked agent's deny removes its CEL rule
		expect(compiled.yaml).toContain("remove:");
		expect(compiled.yaml).toContain("- authorization");
		expect(compiled.yaml).toContain("X-List-Secret: ${LIST_READ_KEY}");
		expect(compiled.yaml).not.toContain("agent:blocked:");
	});

	test("resolves multi-LLM provider cascade workflow -> agent -> skill -> providers.yaml", () => {
		const providers: ProvidersFile = {
			default_provider: "openrouter",
			providers: {
				openrouter: {
					type: "openai",
					base_url: "https://openrouter.ai/api/v1",
					api_key_secret: "OPENROUTER_API_KEY",
					default_model: "openrouter/default",
				},
				ollama: {
					type: "openai",
					base_url: "http://host.docker.internal:11434/v1",
					api_key_secret: "",
					default_model: "llama3.2",
				},
			},
		};
		const fallback = {
			llmProvider: "openai",
			llmBaseURL: "https://openrouter.ai/api/v1",
			llmAPIKey: "fallback-key",
			llmModel: "fallback-model",
		};
		const secrets = new EnvSecretsProvider();

		const fromSkill = resolveModelForAgent({
			spec: { name: "a", skills: ["local_skill"], body: "" },
			skills: {
				local_skill: {
					name: "local_skill",
					provider: "ollama",
					model: "qwen2.5",
					body: "",
				},
			},
			providers,
			fallback,
			secrets,
		});
		expect(fromSkill.providerName).toBe("ollama");
		expect(fromSkill.modelName).toBe("qwen2.5");

		const fromWorkflow = resolveModelForAgent({
			spec: { name: "a", provider: "openrouter", model: "gpt-4o-mini", body: "" },
			skills: {},
			wfProvider: "ollama",
			wfModel: "llama3.3",
			providers,
			fallback,
			secrets,
		});
		expect(fromWorkflow.providerName).toBe("ollama");
		expect(fromWorkflow.modelName).toBe("llama3.3");
	});
});
