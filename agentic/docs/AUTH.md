# Auth & access: keys, profiles, least privilege

Everything about which agent may call which tool, with which upstream credential, lives in
[`workspace/resources.yaml`](../workspace/resources.yaml). Agents, skills and workflows only
reference **profiles** by name (`<resource>:<profile>`).

```
agent / skill / workflow           resources.yaml                         agentgateway
permissions: [todo:write] ──▶ todo.profiles.write ── key: api ──▶ target "todo"  (Authorization: Bearer ${TODO_API_KEY})
                                  tools / deny_tools / tool_auth ──▶ mcpAuthorization allow rules
                                  tool_constraints (args)        ──▶ core-agent pre-call guard
```

## 1. The model in one example

```yaml
resources:
  list:
    type: mcp
    url: http://list-mcp:3002/mcp
    keys: # named upstream credentials: secret NAMES, never values
      reader: { secret: LIST_READ_KEY }
      writer: { secret: LIST_WRITE_KEY }
    profiles:
      read:
        priority: 10
        key: reader
        tools: [read_list] # omitted tools = no tools
      write:
        priority: 20
        inherits: [read] # gets read_list (+ read's key/constraints unless overridden)
        key: writer
        tools: [add_item]
```

An agent with `permissions: [list:write]` can call `read_list` and `add_item`, and the gateway
sends `Bearer ${LIST_WRITE_KEY}` upstream. An agent with only `list:read` sees `read_list` alone,
with the read key.

## 2. Reference

### `keys`

| field         | meaning                                                                                                        |
| ------------- | -------------------------------------------------------------------------------------------------------------- |
| `secret`      | Vault / env secret name (`MY_KEY` or `${MY_KEY}`). Required unless `type: none`.                               |
| `type`        | `bearer` (default) · `header` · `basic` · `none`. Inferred from `header` / `prefix` / `username` when omitted. |
| `header`      | Header name (default `Authorization`).                                                                         |
| `prefix`      | Value prefix for `type: header` (e.g. `"ApiKey "`).                                                            |
| `username`    | Username for `type: basic`.                                                                                    |
| `description` | Shown in the UI.                                                                                               |

A resource can have any number of keys. Referencing a key name that does not exist fails at load
time.

### `profiles.<name>`

| field              | default                 | meaning                                                                                                                                     |
| ------------------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `priority`         | `10`                    | When an agent holds several profiles of one resource, the highest priority supplies the key. Tools are the union.                           |
| `inherits`         | `[]`                    | Parent profiles: their tools, key, `tool_auth` and constraints apply unless this profile overrides them. Unknown parents fail at load time. |
| `key`              | parent's key, else none | Name from `keys:` (or an inline key spec).                                                                                                  |
| `tools`            | `[]` (**no tools**)     | Allowlist. `["*"]` means every tool on the server and must be written explicitly.                                                           |
| `deny_tools`       | `[]`                    | Always blocked, even under `"*"` or inherited. A child that lists a tool explicitly in `tools` lifts an inherited deny.                     |
| `tool_auth`        | `{}`                    | `<tool>: <keyName>`: call this tool with a different key. Also allowed at resource level (applies to every profile).                        |
| `constraints`      | none                    | Checks for every tool of the profile (see below). A child's `constraints` replaces its parent's.                                            |
| `tool_constraints` | `{}`                    | `<tool>: { ... }` checks for one tool. A child's entry for a tool replaces the parent's entry for that tool.                                |
| `actions`          | inferred                | CASL actions (`read`, `write`, `invoke`, `delete`, `manage`). Inferred from the name (`write` = read+write+invoke for MCP).                 |

Legacy `roles:` and `auth_header` / `auth_value: "Bearer ${X}"` still load. New config should use
`profiles` + `keys`.

### Constraints (stricter checks)

```yaml
tool_constraints:
  do_action:
    allowed_args: { action: [tasks_read_by_index, project_views_list] } # value must be one of these
    denied_args: { action: [teams_delete] } # value must not be any of these
    cel: 'request.headers["x-env"] == "prod"' # extra gateway CEL condition
```

- `allowed_args`: on a **tool** constraint, the argument must be present and match (missing =
  denied). On a **profile-wide** `constraints`, it applies only to tools that receive the argument.
  Non-scalar values never match (fail closed).
- `denied_args`: the value, or any element when the value is an array, must not be listed.
- `cel`: appended as `&& (<cel>)` to the agentgateway allow rule(s). It can use `request.headers`,
  `jwt.*`, `mcp.tool.name` and `mcp.tool.target`, but **not** tool arguments: agentgateway does not
  expose arguments to `mcpAuthorization`.

### Granting: `permissions`

On agents, skills and workflows (workflow permissions flow to their steps):

```yaml
permissions:
  - todo:read
  - list:write
  - "!todo:write" # explicit deny: removes that profile's tools (wins over any allow)
```

Unknown resources or profiles are a hard error when core-agent loads the workspace.

## 3. Where each rule is enforced

| rule                                         | enforced by  | how                                                                                                                                                                                                    |
| -------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tools`, `deny_tools`, `!res:profile`        | agentgateway | `make compile-policy` emits fail-closed allow rules: `mcp.tool.name in [...]` or `!(mcp.tool.name in [...])` for wildcards. Denied tools vanish from `tools/list`, and calls return JSON-RPC `-32602`. |
| `key`                                        | agentgateway | Inbound agent token is stripped and the key is set on egress, per target. Profiles with different keys get separate targets (`list-read`, `list-write`).                                               |
| `tool_auth`                                  | agentgateway | A dedicated target `<resource>-<profile>-<key>` with that key. The tool is only allowed through that target.                                                                                           |
| `constraints.cel` / `tool_constraints.*.cel` | agentgateway | Appended to the allow rule (tools with their own CEL get their own rule).                                                                                                                              |
| `allowed_args` / `denied_args`               | core-agent   | `createToolGuard` (`@agent-stack/auth`) runs as the agent's `beforeToolCallback`, re-checks the CASL ability, and returns `{ error }` instead of calling the tool.                                     |

Agents authenticate to the gateway with `Bearer agent:<name>:${AGENT_TOKEN_SECRET}` (or the
secret named by `mcp_token_env`). Only rules for that token match, and anything unmatched is denied.

## 4. Recipes

**Read-only by default, write is opt-in**

```yaml
profiles:
  read: { priority: 10, key: api, tools: [tasks_list, tasks_read] }
  write: { priority: 20, inherits: [read], tools: [tasks_create, tasks_update] }
```

**Everything except destructive tools**

```yaml
write:
  {
    priority: 20,
    inherits: [read],
    tools: ["*"],
    deny_tools: [tasks_delete, projects_delete],
  }
```

**One tool needs an admin key**

```yaml
keys:
  api: { secret: SVC_KEY }
  admin: { type: header, header: X-Admin-Key, secret: SVC_ADMIN_KEY }
profiles:
  ops: { key: api, tools: [status, restart], tool_auth: { restart: admin } }
```

**A generic "run action" tool, limited to safe actions**

```yaml
tool_constraints:
  do_action: { allowed_args: { action: [tasks_read_by_index, teams_list] } }
```

## 5. Workflow

1. Edit `workspace/resources.yaml` (or use **Settings → Tools & Access**).
2. `make compile-policy` writes `gateway/agentgateway-config.yaml`. `make sync` does this too.
3. Put the secrets named in `keys:` in the Vault (**Settings → Secrets**) or the environment.
4. Check a grant in **Tools & Access → Advanced: Permission checker**, or run `bun test packages/auth`.

Code: `packages/resources/src/{base,registry,mcp-resource}.ts` (model), `packages/auth/src/ability.ts`
(CASL), `policy-compiler.ts` (gateway rules), and `tool-guard.ts` (argument checks).
