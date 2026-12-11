import {
	FilesystemWorkspaceBackend,
	InMemoryWorkspaceBackend,
	createEmptyDocument,
	emptyWorkflowStep,
	workflowPermissionsByAgent,
	parseDocumentFromJson,
	parseMarkdownToDocument,
	serializeDocumentToJson,
	serializeDocumentToMarkdown,
	validateWorkspaceDocument,
} from "../src/index";
import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

describe("workflowPermissionsByAgent", () => {
	it("unions workflow + step grants per agent and leaves step denies to core-agent", () => {
		const byAgent = workflowPermissionsByAgent(
			[
				{
					name: "wf",
					permissions: ["artifacts:write"],
					steps: [
						"todo_agent",
						{
							agent: "planner_agent",
							permissions: ["memory:write", "!todo:write"],
							skills: ["sk"],
						},
					],
					body: "",
				},
			],
			{ sk: { name: "sk", permissions: ["list:read", "!list:write"], body: "" } },
		);
		expect(byAgent.get("todo_agent")).toEqual(["artifacts:write"]);
		expect(byAgent.get("planner_agent")).toEqual([
			"artifacts:write",
			"memory:write",
			"list:read",
		]);
	});
});

describe("WorkspaceDocumentCodec (Markdown <-> JSON)", () => {
	it("parses mixed workflow steps and keeps per-step notes on round-trip", () => {
		const rawMd = `---
name: daily_review
type: sequential
steps:
  - todo_agent
  - agent: planner_agent
    notes: |
      Save the briefing as an artifact.
    permissions: ["!todo:write"]
    skills: [daily-briefing]
---

Global runbook.`;
		const doc = parseMarkdownToDocument("workflows", "daily_review.md", rawMd);
		expect(doc.metadata.steps).toEqual([
			{ agent: "todo_agent", notes: "", permissions: [], skills: [] },
			{
				agent: "planner_agent",
				notes: "Save the briefing as an artifact.",
				permissions: ["!todo:write"],
				skills: ["daily-briefing"],
			},
		]);

		const md = serializeDocumentToMarkdown(doc);
		// Steps without notes stay as bare names for readability
		expect(md).toContain("  - todo_agent\n");
		expect(md).toContain("agent: planner_agent");
		const again = parseMarkdownToDocument("workflows", "daily_review.md", md);
		expect(again.metadata.steps).toEqual(doc.metadata.steps);
		expect(again.body).toBe("Global runbook.");

		const fromJson = parseDocumentFromJson("workflows", serializeDocumentToJson(doc));
		expect(fromJson.metadata.steps).toEqual(doc.metadata.steps);
	});

	it("round-trips an AgentDocument without losing fields or extraFrontmatter", () => {
		const rawMd = `---
name: todo_agent
description: Vikunja task specialist
provider: openrouter
model: deepseek/deepseek-v4.1-flash-1017
mcp_token_env: TODO_AGENT_TOKEN
skills:
  - vikunja-triage
  - list-reader
permissions:
  - todo:write
  - list:write
  - "!artifacts:write"
custom_tag: experimental
---

You are **todo_agent**.
`;

		const doc = parseMarkdownToDocument("agents", "todo_agent.md", rawMd);
		expect(doc.kind).toBe("agents");
		expect(doc.id).toBe("todo_agent");
		expect(doc.metadata.name).toBe("todo_agent");
		expect(doc.metadata.skills).toEqual(["vikunja-triage", "list-reader"]);
		expect(doc.metadata.permissions).toEqual([
			"todo:write",
			"list:write",
			"!artifacts:write",
		]);
		expect(doc.extraFrontmatter).toEqual({ custom_tag: "experimental" });

		// JSON round-trip
		const json = serializeDocumentToJson(doc, true);
		const fromJson = parseDocumentFromJson("agents", json);
		expect(fromJson.metadata).toEqual(doc.metadata);
		expect(fromJson.extraFrontmatter).toEqual({ custom_tag: "experimental" });

		// Back to Markdown -> re-parse
		const reExportedMd = serializeDocumentToMarkdown(fromJson);
		expect(reExportedMd).toContain("custom_tag: experimental");
		const reparsed = parseMarkdownToDocument("agents", "todo_agent.md", reExportedMd);
		expect(reparsed.metadata).toEqual(doc.metadata);
		expect(reparsed.body).toBe("You are **todo_agent**.");
	});

	it("validates permission syntax and required fields", () => {
		const doc = createEmptyDocument("agents", "demo");
		doc.metadata.permissions = ["memory:write", "invalid_perm"];
		const result = validateWorkspaceDocument(doc);
		expect(result.valid).toBe(false);
		expect(result.issues.some((i) => i.field === "metadata.permissions")).toBe(true);
	});
});

describe("WorkspaceStorageBackend implementations", () => {
	it("persists canonical .md files and optional JSON mirrors on FilesystemWorkspaceBackend", async () => {
		const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "agent-ws-test-"));
		const mirrorDir = path.join(tmpRoot, ".json-mirror");

		try {
			const backend = new FilesystemWorkspaceBackend({
				rootDir: tmpRoot,
				jsonMirrorDir: mirrorDir,
			});

			const wf = createEmptyDocument("workflows", "daily_review");
			wf.metadata.description = "Daily task review";
			wf.metadata.steps = [
				emptyWorkflowStep("todo_agent"),
				emptyWorkflowStep("planner_agent"),
			];
			wf.metadata.permissions = ["artifacts:write"];

			const saved = await backend.saveDocument(wf);
			expect(saved.filename).toBe("daily_review.md");
			expect(fs.existsSync(path.join(tmpRoot, "workflows", "daily_review.md"))).toBe(
				true,
			);
			expect(fs.existsSync(path.join(mirrorDir, "workflows", "daily_review.json"))).toBe(
				true,
			);

			const exported = await backend.exportMarkdown("workflows", "daily_review");
			expect(exported?.filename).toBe("daily_review.md");
			expect(exported?.content).toContain("todo_agent");

			const snapshot = await backend.exportJsonSnapshot();
			expect(snapshot.workflows).toHaveLength(1);
			expect(snapshot.workflows[0].id).toBe("daily_review");

			await backend.deleteDocument("workflows", "daily_review");
			expect(await backend.getDocument("workflows", "daily_review")).toBeNull();
			expect(fs.existsSync(path.join(mirrorDir, "workflows", "daily_review.json"))).toBe(
				false,
			);
		} finally {
			fs.rmSync(tmpRoot, { recursive: true, force: true });
		}
	});

	it("supports InMemoryWorkspaceBackend CRUD and markdown bundle export", async () => {
		const mem = new InMemoryWorkspaceBackend({
			initialMarkdown: {
				"SOUL.md": "# Soul\nBe concise.",
				"skills/briefing.md":
					"---\nname: briefing\ndescription: Daily summary\n---\nSummarize.",
			},
		});

		const skills = await mem.listDocuments("skills");
		expect(skills).toHaveLength(1);
		expect(skills[0].metadata.name).toBe("briefing");

		const bundle = await mem.exportAllMarkdown();
		expect(bundle["SOUL.md"]).toContain("Be concise.");
		expect(bundle["skills/briefing.md"]).toContain("name: briefing");
	});
});
