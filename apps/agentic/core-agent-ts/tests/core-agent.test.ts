import { ArtifactStore, signAwsV4 } from "../src/artifacts/store.ts";
import { loadConfig } from "../src/config/config.ts";
import { OpenAICompatModel } from "../src/llm/openai.ts";
import { HybridMemoryStore } from "../src/memory/store.ts";
import { createFetchHandler } from "../src/server/server.ts";
import { createSessionService, SqliteSessionService } from "../src/session/store.ts";
import { WorkspaceLoader } from "../src/workspace/loader.ts";
import { defaultNameFromFile, parseMarkdownFile } from "../src/workspace/parser.ts";
import {
	builtinAccessLevel,
	builtinResources,
	loadResources,
	resolveResourceGrants,
} from "../src/workspace/resources.ts";
import { LlmAgent, type BaseAgent } from "@google/adk";
import { afterEach, describe, expect, test } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
	const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
	tempDirs.push(dir);
	return dir;
}

function asLlmAgent(agent: BaseAgent | undefined): LlmAgent {
	if (!(agent instanceof LlmAgent)) {
		throw new TypeError(
			`expected an LlmAgent, got ${agent?.constructor.name ?? "undefined"}`,
		);
	}
	return agent;
}

type BeforeToolCallback = LlmAgent["canonicalBeforeToolCallbacks"][number];

/** Invokes a before-tool guard with minimal tool/context doubles (guards read tool.name and args). */
function invokeGuard(
	guard: BeforeToolCallback,
	name: string,
	args: Record<string, unknown>,
): ReturnType<BeforeToolCallback> {
	return guard({
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test double: guards only read tool.name.
		tool: { name } as never,
		args,
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test double: guards do not use the tool context.
		context: {} as never,
	});
}

function callAs(agent: LlmAgent, name: string, args: Record<string, unknown>) {
	return invokeGuard(agent.canonicalBeforeToolCallbacks[0], name, args);
}

async function readJson<T>(res: Response): Promise<T> {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test helper: the expectations that follow assert the response shape.
	return (await res.json()) as T;
}

afterEach(() => {
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop()!;
		rmSync(dir, { recursive: true, force: true });
	}
});

describe("config", () => {
	test("loads defaults and parses env overrides", () => {
		const defaults = loadConfig({});
		expect(defaults.port).toBe("8080");
		expect(defaults.llmProvider).toBe("openai");
		expect(defaults.llmBaseUrl).toBe("https://openrouter.ai/api/v1");
		expect(defaults.httpTimeoutMs).toBe(90_000);
		expect(defaults.spaceAutoUpload).toBe(false);

		const custom = loadConfig({
			PORT: "9090",
			LLM_PROVIDER: "GEMINI",
			LLM_BASE_URL: "http://localhost:11434/v1///",
			HTTP_TIMEOUT_SECONDS: "30",
			SPACE_AUTO_UPLOAD: "true",
		});
		expect(custom.port).toBe("9090");
		expect(custom.llmProvider).toBe("gemini");
		expect(custom.llmBaseUrl).toBe("http://localhost:11434/v1");
		expect(custom.httpTimeoutMs).toBe(30_000);
		expect(custom.spaceAutoUpload).toBe(true);
	});
});

describe("workspace parser & resources", () => {
	test("parses YAML frontmatter and Markdown body", () => {
		const dir = makeTempDir("core-agent-ts-parser-");
		const file = path.join(dir, "sample.md");
		writeFileSync(
			file,
			"---\r\nname: demo_agent\r\npermissions:\r\n  - memory:write\r\n---\r\n\r\nHello world!\r\n",
		);

		const parsed = parseMarkdownFile<{ name: string; permissions: string[] }>(file);
		expect(parsed.frontmatter.name).toBe("demo_agent");
		expect(parsed.frontmatter.permissions).toEqual(["memory:write"]);
		expect(parsed.body).toBe("Hello world!");
		expect(defaultNameFromFile(file)).toBe("sample");
	});

	test("resolves highest-priority role and inherits tools", () => {
		const registry = builtinResources();
		const grants = resolveResourceGrants(
			{
				name: "tester",
				skills: ["reader_skill"],
				permissions: ["memory:write"],
				body: "",
			},
			{
				reader_skill: {
					name: "reader_skill",
					permissions: ["memory:read", "artifacts:read"],
					body: "",
				},
			},
			[],
			registry,
		);

		expect(grants.memory.role).toBe("write");
		expect(grants.memory.tools).toEqual([
			"append_daily_note",
			"read_memory",
			"save_memory",
			"search_memory",
		]);
		expect(builtinAccessLevel(grants, "memory")).toBe("read-write");
		expect(builtinAccessLevel(grants, "artifacts")).toBe("read-only");
	});

	test("protects builtin resources from being overwritten by resources.yaml", () => {
		const dir = makeTempDir("core-agent-ts-res-");
		const resPath = path.join(dir, "resources.yaml");
		writeFileSync(
			resPath,
			`resources:
  memory:
    type: mcp
  custom_mcp:
    url: http://example.local/mcp
    roles:
      read:
        priority: 10
        tools: ["list_items"]
`,
		);
		const loaded = loadResources(resPath);
		expect(loaded.memory.type).toBe("builtin");
		expect(loaded.custom_mcp.type).toBe("mcp");
	});
});

describe("session, memory, and artifact stores", () => {
	test("SQLite session service persists and retrieves sessions", async () => {
		const dir = makeTempDir("core-agent-ts-sess-");
		const cfg = loadConfig({
			SESSION_BACKEND: "sqlite",
			SESSION_DB_PATH: path.join(dir, "sessions.db"),
		});

		const { service, backendName } = createSessionService(cfg);
		expect(backendName).toBe("sqlite");

		const created = await service.createSession({
			appName: "coordinator",
			userId: "u1",
			sessionId: "s1",
			state: { greeting: "hi" },
		});
		expect(created.id).toBe("s1");
		expect(created.state.greeting).toBe("hi");

		const fetched = await service.getSession({
			appName: "coordinator",
			userId: "u1",
			sessionId: "s1",
		});
		expect(fetched?.id).toBe("s1");
		expect(fetched?.state.greeting).toBe("hi");

		const listed = await service.listSessions({ appName: "coordinator", userId: "u1" });
		expect(listed.sessions.length).toBe(1);

		await service.deleteSession({
			appName: "coordinator",
			userId: "u1",
			sessionId: "s1",
		});
		const afterDelete = await service.getSession({
			appName: "coordinator",
			userId: "u1",
			sessionId: "s1",
		});
		expect(afterDelete).toBeUndefined();

		if (service instanceof SqliteSessionService) service.close();
	});

	test("HybridMemoryStore writes MEMORY.md, daily notes, and searches SQLite + Markdown", async () => {
		const dir = makeTempDir("core-agent-ts-mem-");
		const cfg = loadConfig({
			WORKSPACE_DIR: dir,
			SESSION_BACKEND: "sqlite",
			SESSION_DB_PATH: path.join(dir, "sessions.db"),
		});

		const store = new HybridMemoryStore(cfg);
		store.appendCuratedMemory("Preferences", "Prefers concise TypeScript code");
		const dailyRel = store.appendDailyNote("Ported core-agent to Bun");
		store.storeArchivalFact(
			"coordinator",
			"u1",
			"architecture",
			"Uses bun:sqlite for persistence",
		);

		expect(store.readCuratedMemory()).toContain("Prefers concise TypeScript code");
		expect(dailyRel).toMatch(/^memory\/\d{4}-\d{2}-\d{2}\.md$/);

		const mdHits = await store.searchMemory({
			appName: "coordinator",
			userId: "u1",
			query: "TypeScript",
		});
		expect(mdHits.memories.length).toBeGreaterThan(0);

		const dbHits = await store.searchMemory({
			appName: "coordinator",
			userId: "u1",
			query: "bun:sqlite",
		});
		expect(dbHits.memories.length).toBeGreaterThan(0);

		expect(store.tools("read-only").length).toBe(2);
		expect(store.tools("read-write").length).toBe(4);
		store.close();
	});

	test("ArtifactStore mirrors saved artifacts locally and signs AWSv4 headers", async () => {
		const dir = makeTempDir("core-agent-ts-art-");
		const cfg = loadConfig({
			ARTIFACTS_DIR: dir,
		});
		const store = new ArtifactStore(cfg);

		const version = await store.saveArtifact({
			appName: "coordinator",
			userId: "u1",
			sessionId: "s1",
			filename: "report.md",
			artifact: { text: "# Summary\nAll good." },
		});
		expect(version).toBe(0);

		const mirrored = readFileSync(
			path.join(dir, "coordinator", "u1", "s1", "report.md"),
			"utf8",
		);
		expect(mirrored).toBe("# Summary\nAll good.");

		const signed = signAwsV4({
			method: "PUT",
			url: new URL("https://example.r2.cloudflarestorage.com/bucket/artifacts/report.md"),
			payload: new TextEncoder().encode("hello"),
			contentType: "text/plain",
			accessKey: "AKIAEXAMPLE",
			secretKey: "SECRETEXAMPLE",
			region: "auto",
			service: "s3",
			now: new Date("2026-01-01T00:00:00.000Z"),
		});
		expect(signed.Authorization).toStartWith(
			"AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE/20260101/auto/s3/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=",
		);
	});
});

describe("OpenAICompatModel", () => {
	test("translates ADK LlmRequest with system instruction, tool calls, and tool responses", () => {
		const model = new OpenAICompatModel(
			"https://api.example.com/v1",
			"sk-test",
			"gpt-4o-mini",
		);
		const req = model.buildChatRequest(
			{
				contents: [
					{ role: "user", parts: [{ text: "What is on my list?" }] },
					{
						role: "model",
						parts: [{ functionCall: { name: "list_items", args: { limit: 5 } } }],
					},
					{
						role: "user",
						parts: [
							{ functionResponse: { name: "list_items", response: { items: ["milk"] } } },
						],
					},
				],
				config: {
					systemInstruction: { role: "system", parts: [{ text: "You are helpful." }] },
					temperature: 0.2,
					tools: [
						{
							functionDeclarations: [
								{
									name: "list_items",
									description: "Lists items",
									parametersJsonSchema: {
										type: "object",
										properties: { limit: { type: "number" } },
									},
								},
							],
						},
					],
				},
				liveConnectConfig: {},
				toolsDict: {},
			},
			false,
		);

		expect(req.model).toBe("gpt-4o-mini");
		expect(req.messages[0]).toEqual({ role: "system", content: "You are helpful." });
		expect(req.messages[1]).toEqual({ role: "user", content: "What is on my list?" });
		expect(req.messages[2].role).toBe("assistant");
		expect(req.messages[2].tool_calls?.[0].id).toBe("call_1");
		expect(req.messages[3]).toEqual({
			role: "tool",
			tool_call_id: "call_1",
			name: "list_items",
			content: '{"items":["milk"]}',
		});
		expect(req.tools?.[0].function.name).toBe("list_items");
	});
});

describe("WorkspaceLoader & HTTP server", () => {
	test("per-step workflow notes, skills and denies apply only to that step", async () => {
		const ws = makeTempDir("core-agent-ts-ws-");
		cpSync(path.resolve(import.meta.dir, "../../workspace"), ws, { recursive: true });
		writeFileSync(
			path.join(ws, "workflows", "daily_review.md"),
			[
				"---",
				"name: daily_review",
				"type: sequential",
				"steps:",
				"  - agent: todo_agent",
				"    notes: Only fetch tasks due within 7 days.",
				'    permissions: ["!todo:write"]',
				"  - agent: planner_agent",
				"    skills: [vikunja-triage]",
				"---",
				"",
				"Workflow-wide notes.",
			].join("\n"),
		);
		const cfg = loadConfig({
			WORKSPACE_DIR: ws,
			SESSION_BACKEND: "memory",
			ARTIFACTS_DIR: ws,
		});
		const loader = new WorkspaceLoader(
			cfg,
			new HybridMemoryStore(cfg),
			new ArtifactStore(cfg),
		);

		const wf = loader.loadAgent("daily_review");
		const [todoStep, plannerStep] = wf.subAgents.map((a) => asLlmAgent(a));
		expect(todoStep.name).toBe("todo_agent");
		expect(todoStep.instruction).toContain(
			"Workflow step notes: daily_review (step 1 of 2: todo_agent)",
		);
		expect(todoStep.instruction).toContain("Only fetch tasks due within 7 days.");
		expect(plannerStep.instruction).not.toContain("Workflow step notes");
		expect(plannerStep.instruction).toContain("Skill: Vikunja Triage");

		// Step deny of todo:write drops the agent to its read profile for this step only
		const bulk = { action: "tasks_bulk_update" };
		expect(await callAs(todoStep, "todo_do_action", bulk)).toMatchObject({
			error: expect.any(String),
		});

		// Same agents outside the workflow are unaffected
		const standalone = asLlmAgent(loader.loadAgent("todo_agent"));
		expect(standalone.instruction).not.toContain("Only fetch tasks due within 7 days.");
		expect(await callAs(standalone, "todo_do_action", bulk)).toBeUndefined();
		const plannerAlone = asLlmAgent(loader.loadAgent("planner_agent"));
		expect(plannerAlone.instruction).not.toContain("Skill: Vikunja Triage");
	});

	test("loads real repo workspace/ and serves ADK REST API + /ui/", async () => {
		const realWorkspace = path.resolve(import.meta.dir, "../../workspace");
		const tmpDir = makeTempDir("core-agent-ts-srv-");
		const cfg = loadConfig({
			WORKSPACE_DIR: realWorkspace,
			SESSION_BACKEND: "memory",
			ARTIFACTS_DIR: tmpDir,
		});

		const { service: sessionSvc } = createSessionService(cfg);
		const memStore = new HybridMemoryStore(cfg);
		const artStore = new ArtifactStore(cfg);
		const loader = new WorkspaceLoader(cfg, memStore, artStore);

		const apps = loader.listAgents();
		expect(apps).toContain("coordinator");
		expect(apps).toContain("todo_agent");
		expect(apps).toContain("planner_agent");
		expect(apps).toContain("daily_review");

		// MCP agents get a fail-closed argument guard (resources.yaml tool_constraints / deny_tools)
		const todoAgent = asLlmAgent(loader.loadAgent("todo_agent"));
		const [guard] = todoAgent.canonicalBeforeToolCallbacks;
		expect(guard).toBeDefined();
		const call = (name: string, args: Record<string, unknown>) =>
			invokeGuard(guard, name, args);
		expect(await call("todo_do_action", { action: "tasks_bulk_update" })).toBeUndefined();
		expect(await call("todo_do_action", { action: "teams_delete" })).toMatchObject({
			error: expect.stringContaining("is denied"),
		});
		expect(await call("todo_tasks_delete", {})).toMatchObject({
			error: expect.stringContaining("DENY"),
		});

		const handle = createFetchHandler({
			loader,
			sessionService: sessionSvc,
			memoryService: memStore,
			artifactService: artStore,
		});

		try {
			const base = "http://127.0.0.1:8080";

			const appsRes = await handle(new Request(`${base}/api/list-apps`));
			expect(appsRes.status).toBe(200);
			const appsJson = await readJson<string[]>(appsRes);
			expect(appsJson[0]).toBe(loader.rootAgentName());
			expect(appsJson).toContain("coordinator");

			const uiRedirect = await handle(new Request(`${base}/ui/`));
			expect(uiRedirect.status).toBe(302);
			expect(uiRedirect.headers.get("location")).toBe(`${base}/dev-ui/`);

			const devUiRes = await handle(new Request(`${base}/dev-ui/`));
			expect(devUiRes.status).toBe(200);
			expect(await devUiRes.text()).toContain("Agent Development Kit Dev UI");

			const rtCfgRes = await handle(
				new Request(`${base}/dev-ui/assets/config/runtime-config.json`),
			);
			expect(rtCfgRes.status).toBe(200);
			expect(await rtCfgRes.json()).toEqual({ backendUrl: "" });

			const builderRes = await handle(
				new Request(`${base}/dev/apps/coordinator/builder`),
			);
			expect(builderRes.status).toBe(200);
			const builderYaml = await builderRes.text();
			expect(builderYaml).toContain("agent_class: LlmAgent");
			expect(builderYaml).toContain("name: coordinator");

			const subBuilderRes = await handle(
				new Request(
					`${base}/dev/apps/coordinator/builder?file_path=./todo_agent.yaml&tmp=true`,
				),
			);
			expect(subBuilderRes.status).toBe(200);
			expect(await subBuilderRes.text()).toContain("name: todo_agent");

			const graphRes = await handle(
				new Request(`${base}/dev/apps/coordinator/build_graph`),
			);
			expect(graphRes.status).toBe(200);
			const graphJson = await readJson<{
				name: string;
				root_agent: { name: string };
			}>(graphRes);
			expect(graphJson.name).toBe("coordinator");
			expect(graphJson.root_agent.name).toBe("coordinator");

			const dotRes = await handle(
				new Request(`${base}/dev/apps/coordinator/build_graph_image?dark_mode=true`),
			);
			expect(dotRes.status).toBe(200);
			const dotJson = await readJson<{ dotSrc: string }>(dotRes);
			expect(dotJson.dotSrc).toContain("digraph");

			// Draft builder app lifecycle (create tmp -> list -> cancel)
			const draftForm = new FormData();
			draftForm.append(
				"files",
				new File(
					[
						"name: draft_agent\nagent_class: LlmAgent\nmodel: openai/gpt-4o-mini\ninstruction: Hello draft\n",
					],
					"draft_agent/root_agent.yaml",
					{ type: "application/x-yaml" },
				),
			);
			const draftSave = await handle(
				new Request(`${base}/dev/apps/draft_agent/builder/save?tmp=true`, {
					method: "POST",
					body: draftForm,
				}),
			);
			expect(draftSave.status).toBe(200);
			expect(await draftSave.json()).toBe(true);

			const listWithDraft = await readJson<string[]>(
				await handle(new Request(`${base}/list-apps`)),
			);
			expect(listWithDraft).toContain("draft_agent");

			const draftGet = await handle(new Request(`${base}/dev/apps/draft_agent/builder`));
			expect(draftGet.status).toBe(200);
			expect(await draftGet.text()).toContain("Hello draft");

			const cancelRes = await handle(
				new Request(`${base}/dev/apps/draft_agent/builder/cancel`, { method: "POST" }),
			);
			expect(cancelRes.status).toBe(200);
			const listAfterCancel = await readJson<string[]>(
				await handle(new Request(`${base}/list-apps`)),
			);
			expect(listAfterCancel).not.toContain("draft_agent");

			const sessRes = await handle(
				new Request(`${base}/api/apps/coordinator/users/u1/sessions/s1`, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ state: { theme: "dark" } }),
				}),
			);
			expect(sessRes.status).toBe(200);
			const sessJson = await readJson<{
				id: string;
				state: Record<string, unknown>;
			}>(sessRes);
			expect(sessJson.id).toBe("s1");
			expect(sessJson.state.theme).toBe("dark");

			await artStore.saveArtifact({
				appName: "coordinator",
				userId: "u1",
				sessionId: "s1",
				filename: "hello.txt",
				artifact: { text: "hello artifact" },
			});

			const artRes = await handle(
				new Request(
					`${base}/api/apps/coordinator/users/u1/sessions/s1/artifacts/hello.txt`,
				),
			);
			expect(artRes.status).toBe(200);
			expect(await artRes.text()).toBe("hello artifact");
		} finally {
			await loader.close();
			memStore.close();
		}
	});

	test("persists ADK Builder saves to workspace Markdown while preserving frontmatter", async () => {
		const wsDir = makeTempDir("core-agent-ts-builder-ws-");
		const agentsDir = path.join(wsDir, "agents");
		const { mkdirSync } = await import("node:fs");
		mkdirSync(agentsDir, { recursive: true });
		writeFileSync(
			path.join(agentsDir, "helper.md"),
			"---\nname: helper\ndescription: Old desc\npermissions:\n  - memory:write\nskills:\n  - daily-briefing\n---\n\nOld instructions.\n",
		);

		const cfg = loadConfig({
			WORKSPACE_DIR: wsDir,
			SESSION_BACKEND: "memory",
		});
		const { service: sessionSvc } = createSessionService(cfg);
		const loader = new WorkspaceLoader(cfg, null, null);
		const handle = createFetchHandler({ loader, sessionService: sessionSvc });

		try {
			const form = new FormData();
			form.append(
				"files",
				new File(
					[
						"name: helper\nagent_class: LlmAgent\nmodel: openai/gpt-4o\ndescription: Updated desc\ninstruction: New builder instructions.\n",
					],
					"helper/root_agent.yaml",
					{ type: "application/x-yaml" },
				),
			);
			const saveRes = await handle(
				new Request("http://127.0.0.1:8080/dev/apps/helper/builder/save", {
					method: "POST",
					body: form,
				}),
			);
			expect(saveRes.status).toBe(200);
			expect(await saveRes.json()).toBe(true);

			const savedMd = readFileSync(path.join(agentsDir, "helper.md"), "utf8");
			expect(savedMd).toContain("memory:write");
			expect(savedMd).toContain("daily-briefing");
			expect(savedMd).toContain("Updated desc");
			expect(savedMd).toContain("New builder instructions.");
			expect(loader.getAgentSpec("helper")?.description).toBe("Updated desc");
		} finally {
			await loader.close();
		}
	});
});
