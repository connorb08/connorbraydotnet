import {
	buildAgentAbility,
	checkAgentPermission,
	checkToolArgs,
	compileGatewayPolicy,
	createToolGuard,
} from "../src/index.ts";
import {
	BUILTIN_RESOURCE_SPECS,
	McpResource,
	buildResourceRegistryFromSpecs,
	type AgentSpec,
	type ResourceSpec,
} from "@agent-stack/resources";
import { EnvSecretsProvider } from "@agent-stack/secrets";
import { describe, expect, test } from "bun:test";

const secrets = new EnvSecretsProvider();

function registry(extra: Record<string, ResourceSpec>) {
	return buildResourceRegistryFromSpecs({
		...structuredClone(BUILTIN_RESOURCE_SPECS),
		...extra,
	});
}

function agent(name: string, permissions: string[]): AgentSpec {
	return { name, permissions, body: "" };
}

function compile(reg: ReturnType<typeof registry>, agents: AgentSpec[]) {
	return compileGatewayPolicy({
		registry: reg,
		providers: { default_provider: "x", providers: {} },
		agents,
		skills: {},
		workflows: [],
		secrets,
	});
}

const LIST: ResourceSpec = {
	type: "mcp",
	url: "http://list:3002/mcp",
	keys: {
		reader: { secret: "LIST_READ_KEY" },
		writer: { secret: "${LIST_WRITE_KEY}" },
		admin: { type: "header", header: "X-Api-Key", secret: "LIST_ADMIN_KEY" },
	},
	profiles: {
		read: { priority: 10, key: "reader", tools: ["read_list"] },
		write: { priority: 20, inherits: ["read"], key: "writer", tools: ["add_item"] },
	},
};

describe("keys & profiles", () => {
	test("named keys resolve to typed secret refs and children inherit the parent key", () => {
		const reg = registry({
			svc: {
				type: "mcp",
				url: "http://svc/mcp",
				keys: { api: { secret: "SVC_KEY" } },
				profiles: {
					read: { priority: 10, key: "api", tools: ["get"] },
					write: { priority: 20, inherits: ["read"], tools: ["put"] },
				},
			},
		});
		const svc = reg.get("svc")!;
		expect(svc.keys.api).toEqual({
			type: "bearer_secret",
			secretRef: "SVC_KEY",
			headerName: "Authorization",
			keyName: "api",
		});
		expect(svc.roles.write.auth).toMatchObject({ secretRef: "SVC_KEY", keyName: "api" });
		expect(svc.resolveTools(["write"])).toEqual(["get", "put"]);
	});

	test("`${VAR}` secret syntax is normalised and header keys keep their header", () => {
		const list = registry({ list: LIST }).get("list")!;
		expect(list.keys.writer).toMatchObject({
			type: "bearer_secret",
			secretRef: "LIST_WRITE_KEY",
		});
		expect(list.keys.admin).toMatchObject({
			type: "header_secret",
			headerName: "X-Api-Key",
			secretRef: "LIST_ADMIN_KEY",
		});
	});

	test("omitting tools grants no tools (least privilege)", () => {
		const reg = registry({
			svc: { type: "mcp", url: "http://svc/mcp", profiles: { read: { priority: 10 } } },
		});
		const ctx = buildAgentAbility({
			agent: agent("a", ["svc:read"]),
			skills: {},
			registry: reg,
			secrets,
		});
		expect(ctx.grants[0].tools).toEqual([]);
		expect(checkAgentPermission(ctx, "invoke", "svc", "anything").allowed).toBe(false);
		expect(compile(reg, [agent("a", ["svc:read"])]).ruleCount).toBe(0);
	});

	test("unknown key references, unknown parents and bad tool names fail at load time", () => {
		expect(() =>
			registry({
				svc: {
					type: "mcp",
					url: "http://svc/mcp",
					profiles: { read: { key: "nope", tools: [] } },
				},
			}),
		).toThrow(/Unknown key "nope"/);
		expect(() =>
			registry({
				svc: {
					type: "mcp",
					url: "http://svc/mcp",
					profiles: { w: { inherits: ["r"], tools: [] } },
				},
			}),
		).toThrow(/inherits unknown profile "r"/);
		expect(() =>
			registry({
				svc: {
					type: "mcp",
					url: "http://svc/mcp",
					profiles: { r: { tools: ['x" || true'] } },
				},
			}),
		).toThrow(/Invalid tool name/);
	});

	test("legacy roles + auth_header/auth_value still load", () => {
		const reg = registry({
			old: {
				type: "mcp",
				url: "http://old/mcp",
				roles: {
					read: {
						priority: 10,
						auth_header: "Authorization",
						auth_value: "Bearer ${OLD_KEY}",
						tools: ["*"],
					},
				},
			},
		});
		expect(reg.get("old")!.roles.read.auth).toMatchObject({
			type: "bearer_secret",
			secretRef: "OLD_KEY",
		});
	});
});

describe("deny_tools", () => {
	const reg = registry({
		todo: {
			type: "mcp",
			url: "http://todo/mcp",
			keys: { api: { secret: "TODO_API_KEY" } },
			profiles: {
				read: { priority: 10, key: "api", tools: ["tasks_list"] },
				write: {
					priority: 20,
					inherits: ["read"],
					tools: ["*"],
					deny_tools: ["tasks_delete"],
				},
			},
		},
	});

	test("blocks a tool even under a wildcard, in CASL and in the compiled gateway rule", () => {
		const ctx = buildAgentAbility({
			agent: agent("w", ["todo:write"]),
			skills: {},
			registry: reg,
			secrets,
		});
		expect(ctx.grants[0].deniedTools).toEqual(["tasks_delete"]);
		expect(checkAgentPermission(ctx, "invoke", "todo", "tasks_create").allowed).toBe(
			true,
		);
		expect(checkAgentPermission(ctx, "invoke", "todo", "tasks_delete").allowed).toBe(
			false,
		);

		const out = compile(reg, [agent("w", ["todo:write"])]);
		expect(out.ruleCount).toBe(1);
		expect(out.yaml).toContain('!(mcp.tool.name in ["tasks_delete"])');
	});

	test("explicit `!resource:profile` removes that profile's tools from a wildcard grant", () => {
		const ctx = buildAgentAbility({
			agent: agent("w", ["todo:write", "!todo:read"]),
			skills: {},
			registry: reg,
			secrets,
		});
		expect(ctx.grants[0].deniedTools).toEqual(["tasks_delete", "tasks_list"]);
		expect(checkAgentPermission(ctx, "invoke", "todo", "tasks_list").allowed).toBe(false);
		const out = compile(reg, [agent("w", ["todo:write", "!todo:read"])]);
		expect(out.yaml).toContain('!(mcp.tool.name in ["tasks_delete", "tasks_list"])');
	});

	test("a child that explicitly lists a tool lifts the parent's deny", () => {
		const r = registry({
			svc: {
				type: "mcp",
				url: "http://svc/mcp",
				profiles: {
					base: { priority: 10, tools: ["*"], deny_tools: ["purge"] },
					admin: { priority: 20, inherits: ["base"], tools: ["purge"] },
				},
			},
		}).get("svc")!;
		expect(r.resolveDenyTools(["base"])).toEqual(["purge"]);
		expect(r.resolveDenyTools(["admin"])).toEqual([]);
	});
});

describe("tool_auth (per-tool keys)", () => {
	const reg = registry({
		list: {
			...LIST,
			profiles: {
				...LIST.profiles,
				split: {
					priority: 30,
					key: "reader",
					tools: ["read_list", "add_item"],
					tool_auth: { add_item: "writer" },
				},
			},
		},
	});

	test("routes the overridden tool through a dedicated credential target only", () => {
		const list = reg.get("list");
		if (!(list instanceof McpResource))
			throw new Error("expected list to be McpResource");
		expect(list.getToolTargetOverrides("split")).toEqual({
			add_item: "list-split-writer",
		});
		const targets = list
			.toGatewayTargets("split")
			.map((t) => [t.name, t.authPlaceholder]);
		expect(targets).toEqual([
			["list-split", "Bearer ${LIST_READ_KEY}"],
			["list-split-writer", "Bearer ${LIST_WRITE_KEY}"],
		]);
		expect(list.getAuthStatus("split", secrets, "add_item").keyName).toBe("writer");

		const out = compile(reg, [agent("s", ["list:split"])]);
		expect(out.yaml).toContain(
			'mcp.tool.target == "list-split" && mcp.tool.name in ["read_list"]',
		);
		expect(out.yaml).toContain(
			'mcp.tool.target == "list-split-writer" && mcp.tool.name == "add_item"',
		);
	});

	test("tool_auth on an unknown key is rejected", () => {
		expect(() =>
			registry({
				list: {
					...LIST,
					profiles: { read: { key: "reader", tools: ["a"], tool_auth: { a: "ghost" } } },
				},
			}),
		).toThrow(/Unknown key "ghost"/);
	});
});

describe("constraints", () => {
	const reg = registry({
		todo: {
			type: "mcp",
			url: "http://todo/mcp",
			keys: { api: { secret: "TODO_API_KEY" } },
			profiles: {
				read: {
					priority: 10,
					key: "api",
					tools: ["do_action", "tasks_list"],
					constraints: { cel: 'request.headers["x-env"] == "prod"' },
					tool_constraints: {
						do_action: { allowed_args: { action: ["tasks_read_by_index"] } },
					},
				},
				write: {
					priority: 20,
					inherits: ["read"],
					tools: ["*"],
					tool_constraints: {
						do_action: { denied_args: { action: ["teams_delete"] } },
						tasks_list: { cel: "true" },
					},
				},
			},
		},
	});
	const todo = reg.get("todo")!;

	test("child tool_constraints replace the parent's entry per tool; profile constraints inherit", () => {
		expect(todo.resolveConstraints("write")).toEqual({
			constraints: { cel: 'request.headers["x-env"] == "prod"' },
			toolConstraints: {
				do_action: { denied_args: { action: ["teams_delete"] } },
				tasks_list: { cel: "true" },
			},
		});
	});

	test("allowed_args / denied_args are checked fail-closed", () => {
		const read = todo.resolveConstraints("read");
		expect(
			checkToolArgs(read, "do_action", { action: "tasks_read_by_index" }),
		).toBeNull();
		expect(checkToolArgs(read, "do_action", { action: "tasks_bulk_update" })).toMatch(
			/not in allowed/,
		);
		expect(checkToolArgs(read, "do_action", {})).toMatch(/is required/);
		expect(checkToolArgs(read, "do_action", { action: ["tasks_read_by_index"] })).toMatch(
			/not in allowed/,
		);
		expect(checkToolArgs(read, "tasks_list", {})).toBeNull();

		const write = todo.resolveConstraints("write");
		expect(checkToolArgs(write, "do_action", { action: "teams_delete" })).toMatch(
			/is denied/,
		);
		expect(checkToolArgs(write, "do_action", { action: "tasks_bulk_update" })).toBeNull();
	});

	test("profile-wide allowed_args only applies to tools that receive the argument", () => {
		const c = {
			constraints: { allowed_args: { project_id: [1, 2] } },
			toolConstraints: {},
		};
		expect(checkToolArgs(c, "tasks_list", {})).toBeNull();
		expect(checkToolArgs(c, "tasks_list", { project_id: 2 })).toBeNull();
		expect(checkToolArgs(c, "tasks_list", { project_id: "2" })).toBeNull();
		expect(checkToolArgs(c, "tasks_list", { project_id: 3 })).toMatch(/not in allowed/);
	});

	test("CEL constraints are compiled into gateway rules", () => {
		const out = compile(reg, [agent("w", ["todo:write"])]);
		// wildcard rule excludes tasks_list (it has its own CEL rule) and carries the profile CEL
		expect(out.yaml).toContain('!(mcp.tool.name in ["tasks_list"])');
		expect(out.yaml).toContain('mcp.tool.name == "tasks_list"');
		expect(out.yaml).toContain('(request.headers["x-env"] == "prod")');
		expect(out.ruleCount).toBe(2);
	});

	test("the tool guard maps `<target>_<tool>` names and enforces ability + arguments", () => {
		const ctx = buildAgentAbility({
			agent: agent("r", ["todo:read"]),
			skills: {},
			registry: reg,
			secrets,
		});
		const guard = createToolGuard(ctx, reg);
		expect(guard("todo_do_action", { action: "tasks_read_by_index" })).toMatchObject({
			allowed: true,
			resourceId: "todo",
			tool: "do_action",
		});
		expect(guard("todo_do_action", { action: "teams_delete" }).allowed).toBe(false);
		expect(guard("todo_tasks_delete", {})).toMatchObject({
			allowed: false,
			tool: "tasks_delete",
		});
		expect(guard("save_memory", {}).allowed).toBe(true);
	});
});
