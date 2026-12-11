# Markdown-Driven Multi-Agent Workspace (Google ADK Web UI + agentgateway + Vikunja MCP)

A lightweight, local-first multi-agent workspace designed for **OrbStack / Rancher Desktop (k3s)** where **agents, skills, personas, and workflows are defined in plain Markdown files** (`workspace/`) — no Go recompilation needed — and managed interactively through **Google ADK's built-in Web UI** (`http://localhost:8080`).

---

## Architecture

```mermaid
flowchart LR
    Browser["Browser<br/>ADK Web UI :8080<br/>agentgateway UI :15000/ui"]
    WS["workspace/ (Plain Markdown)<br/>SOUL.md<br/>agents/*.md<br/>skills/*.md<br/>workflows/*.md"]

    subgraph NS["Kubernetes Namespace: agent-stack"]
        Core["core-agent (Go ADK Web UI)<br/>Hot-reloads Markdown workspace<br/>SQLite sessions"]
        GW["agentgateway<br/>CEL RBAC + Header Swap<br/>MCP :3000 | LLM :4000 | UI :15000"]
        WS -.->|"ConfigMap hot-reload<br/>(make sync)"| Core
        Browser --> Core
        Browser --> GW
        Core -->|"MCP + scoped Bearer token"| GW
    end

    Vikunja["Vikunja MCP (Tailscale)<br/>https://todo.sole-pickerel.ts.net/api/v2/mcp"]
    LLM["OpenRouter / OpenAI / Gemini / Ollama"]

    GW -->|"Swaps to Vikunja tk_... token"| Vikunja
    Core -->|"LLM API"| LLM
    GW -->|"OpenRouter :4000"| LLM
```

---

## Managing Agents, Skills, & Workflows in Plain Text

Everything lives in `workspace/` as plain text files with YAML frontmatter:

```text
workspace/
├── SOUL.md                      # Global persona & rules prepended to every agent
├── MEMORY.md                    # Curated long-term memory (injected + editable via save_memory)
├── memory/YYYY-MM-DD.md         # Daily timestamped notes (appended via append_daily_note)
├── resources.yaml               # Resources, named keys & least-privilege access profiles (docs/AUTH.md)
├── agents/
│   ├── coordinator.md           # Default root router (`memory:write`, `artifacts:read`)
│   ├── todo_agent.md            # Escalates `todo:read`+`list:read` skills -> `todo:write`+`list:write`
│   └── planner_agent.md         # Attaches `list-reader` skill -> strictly `list:read` (`LIST_READ_KEY`)
├── skills/
│   ├── vikunja-triage.md        # Grants `todo:read`
│   ├── list-reader.md           # Grants `list:read`
│   └── daily-briefing.md        # Reusable daily focus plan template
└── workflows/
    └── daily_review.md          # Sequential workflow (`steps: [todo_agent, planner_agent]`, `artifacts:write`)
```

### Resources, Keys & Access Profiles (least privilege)
Full reference: [docs/AUTH.md](docs/AUTH.md).
- **Built-in non-removable resources**: `memory` (`read`, `write`) and `artifacts` (`read`, `write`).
- **MCP resources** live in [workspace/resources.yaml](workspace/resources.yaml). Each has named **`keys`** (Vault secret names; there can be several) and **`profiles`**, such as `read` and `write`. Each profile sets its `key`, allowed `tools` (omitted means **no tools**; `"*"` must be written explicitly), `deny_tools`, per-tool key overrides (`tool_auth`) and argument/CEL checks (`constraints`, `tool_constraints`).
- **Attach `<resource>:<profile>` anywhere** (on skills, agents, or workflows). `!<resource>:<profile>` is an explicit deny that always wins:
  ```yaml
  permissions:
    - todo:write
    - list:read
    - "!todo:read"
  ```
- **Enforcement**: `make compile-policy` (run by `make sync` / `make up`) compiles fail-closed agentgateway rules: per-profile and per-tool-key targets, tool allow/deny lists, and CEL. Argument checks (`allowed_args` / `denied_args`) run in core-agent before each tool call.

### Hybrid Memory & Artifacts (Direct Download + Cloudflare R2 Space)
- **Curated + Archival Memory**: Agents see `workspace/MEMORY.md` automatically and (when granted `memory: read-write`) get `read_memory`, `save_memory`, `append_daily_note`, and `search_memory` (searching both Markdown notes and SQLite `adk_memories`, synced to your dedicated AI Git repo).
- **Artifacts**: Agents with `artifacts: read-write` get `save_artifact` and `list_artifacts`. Every artifact is immediately downloadable from Google ADK Web UI (`/ui/`) and `GET /api/apps/{app}/users/{user}/sessions/{session}/artifacts/{name}`, and optionally uploaded to a **Cloudflare R2 Space** bucket when `SPACE_ENDPOINT`, `SPACE_BUCKET`, `SPACE_ACCESS_KEY_ID`, and `SPACE_SECRET_ACCESS_KEY` are set in `.env`.
- **Frontend Starter (`web/`)**: Includes a React Router v7 starter `web/package.json` ready to layer a custom UI on top of `core-agent` and `agentgateway`.

### Add a New Agent (No Go Required)
Create `workspace/agents/my_agent.md`:
```markdown
---
name: my_agent
description: Short summary used by coordinator to decide when to delegate here.
model: ""                        # Optional OpenRouter model override (blank = LLM_MODEL)
mcp_token_env: TODO_AGENT_TOKEN  # Optional env var holding scoped Bearer token for agentgateway
skills:
  - vikunja-triage
sub_agents: []                   # Optional child agents this agent can transfer to
---

Your system prompt instructions go right here in plain Markdown.
```

### Add a Multi-Step Workflow (No Go Required)
Create `workspace/workflows/my_workflow.md`:
```markdown
---
name: my_workflow
type: sequential                 # sequential | parallel | loop
description: Runs todo_agent then planner_agent in order.
steps:
  - todo_agent                   # bare name: the agent as defined
  - agent: planner_agent         # or a step with its own settings:
    notes: |                     #   runbook appended to this step's instructions
      Prioritize the top 3 tasks and save the briefing as an artifact.
    permissions: ["!list:read"]  #   extra grants / denies for this step only
    skills: [vikunja-triage]     #   extra skills for this step only
max_iterations: 3                # Optional, used when type: loop
---
Workflow-wide runbook for operators (not sent to agents).
```

Step settings apply only while the agent runs as that step (for a nested workflow step, to every agent inside it). Step denies are enforced by core-agent for that step alone. Step grants also go into the agent's gateway rules, because agentgateway sees one token per agent, wherever it runs. In the web UI, open a step's settings with the gear button in **Workflow → Pipeline**.

### Hot-Reload Changes (No Go Build, No Pod Restart!)
After editing any `.md` file in `workspace/`:
```bash
make sync
```
Kubelet updates the ConfigMap mounts inside `core-agent`, and the Markdown `WorkspaceLoader` detects the SHA-256 content change and reloads all agents, skills, and workflows automatically. Refresh the agent dropdown in **Google ADK Web UI** (`http://localhost:8080/ui/`) and your changes are live.

---

## Dedicated AI Config & State GitHub Repo (Bidirectional Autosync)

Point `GIT_SYNC_REPO` at a **dedicated private GitHub repo** (separate from this code/infra repo) to keep all your AI definitions, gateway rules, and ADK session history versioned and portable:

```text
<your-ai-state-repo>/
├── gateway/
│   └── agentgateway-config.yaml   # Redacted MCP/LLM/RBAC YAML (synced with Admin UI)
├── workspace/
│   ├── SOUL.md                    # Global persona & rules
│   ├── agents/*.md                # Agent definitions
│   ├── skills/*.md                # Reusable skills
│   └── workflows/*.md             # Multi-step workflows
└── adk-state/
    └── sessions.db.sql            # Deterministic SQLite dump of ADK sessions & state
```

How it works (`k8s/08-git-sync-scripts.yaml`):
- **Empty repo bootstrap**: On first run against a brand-new private repo, both sidecars automatically commit and push your initial `gateway/` and `workspace/` files.
- **Git -> Cluster**: Pushing commits to your AI repo pulls changes every `GIT_SYNC_INTERVAL` seconds (`30s`) and hot-reloads both `agentgateway` and `core-agent` with zero pod restarts.
- **Cluster -> Git**:
  - Edits saved in the `agentgateway` Admin UI (`http://localhost:15000/ui`) are **secret-redacted** (with a fail-closed leak check) and pushed to `gateway/agentgateway-config.yaml`.
  - ADK SQLite sessions & state (`/data/sessions.db`) are dumped cleanly as SQL text to `adk-state/sessions.db.sql` and pushed whenever conversations change — and **automatically restored** before `core-agent` starts after a pod restart or `make reset`.

Enable it by creating a private GitHub repo (e.g. `my-ai-state`) + a fine-grained PAT (`Contents: Read & Write` on that repo only), adding these to `.env`, and running `make update`:
```bash
GIT_SYNC_REPO=https://github.com/your-user/my-ai-state.git
GIT_SYNC_BRANCH=main
GIT_SYNC_TOKEN=github_pat_...
GIT_SYNC_INTERVAL=30
```
Leave `GIT_SYNC_REPO` blank to stay in local `make sync` ConfigMap mode.

---

## Monorepo Layout

`apps/agentic` is part of the root Bun workspace: one `bun.lock`, versions from the root `package.json` catalog, and `tsc -b` project references like the rest of the repo.

| Path | Package | Notes |
| --- | --- | --- |
| `core-agent-ts/` | `@agent-stack/core-agent-ts` | ADK runtime (Bun) |
| `web/` | `@agent-stack/web` | React Router control plane; uses the root `components` and `themes` packages |
| `plugins/list-mcp/` | `@agent-stack/list-mcp` | Test MCP server (Bun) |
| `packages/{auth,resources,secrets}/` | `@agent-stack/*` | Shared libraries for the apps above |
| `apphost/` | `@agent-stack/apphost` | Aspire AppHost for `make dev` (own `tsconfig.apphost.json`, outside `tsc -b`) |
| `scripts/` | (in `agentic`) | `compile-gateway-policy.ts` and cluster helper scripts |

- `bun run typecheck` here, or `bun run typecheck` at the repo root, builds every project through `tsconfig.json` references. Agentic projects keep `noUncheckedIndexedAccess` off for now; the rest of the base config applies.
- `bun run test` here runs the Bun unit tests.
- Images build with the monorepo root as context (`make build`), so they install from the root lockfile and pick up shared packages. The root `.dockerignore` keeps `node_modules`, build output, and local state out of the context.

---

## Local Development (Aspire)

`make dev` runs the whole stack on your machine with the [Aspire](https://aspire.dev) dashboard. The AppHost is a TypeScript module run by Bun ([apphost/apphost.mts](apphost/apphost.mts)), so no .NET project is needed. No cluster or containers are involved; every service runs as a host process with hot reload, on the same ports `make ui` forwards:

| Resource | URL | Runs |
| --- | --- | --- |
| `web` | http://localhost:3005 | `bun run dev` in `web/` (Vite HMR) |
| `core-agent` | http://localhost:8080/ui/ | `bun --watch` on `core-agent-ts/src/index.ts` |
| `agentgateway` | http://localhost:3000/mcp, :4000, http://localhost:15000/ui | native `agentgateway` binary |
| `list-mcp` | http://localhost:3002 | `bun --watch` on `plugins/list-mcp/src/index.ts` |
| Aspire dashboard | http://localhost:18888 | logs, traces, env, restart buttons |

```bash
mise install           # Aspire CLI + agentgateway, pinned in mise.toml (run `mise trust` first if asked)
bun install            # from the monorepo root: one install for every workspace, agentic included
cp .env.example .env   # Same settings as the cluster; unset secrets use the `make up` defaults
make dev               # = cd apphost && aspire run
```

How it maps to the cluster:
- **Secrets** come from your shell, then `.env`, then the same defaults as `make up`. Each service gets the same subset as its Kubernetes Secret mounts (for example, `core-agent` never sees `TODO_API_KEY` or the list keys). They are Aspire secret parameters, so the dashboard masks them.
- **Gateway policy**: on startup the AppHost runs `compile-policy` (as `make sync` does), fills in the `${...}` placeholders in `gateway/agentgateway-config.yaml` (as the `render-config` init container does), and points `*.agent-stack.svc.cluster.local` MCP targets at `127.0.0.1`. The result goes to `.aspire-local/agentgateway-config.yaml`. After changing permissions in `workspace/`, run `make compile-policy`: the AppHost re-renders the config and agentgateway hot-reloads it.
- **Workspace**: `core-agent` and `web` use `workspace/` in this repo directly, so edits from the web UI or `save_memory` show up in `git status`. No `make sync` is needed.
- **State** (SQLite sessions, artifacts, list data, secrets vault) lives in `.aspire-local/` (gitignored). Delete it to reset.
- **Not run locally**: the git-sync sidecars, NetworkPolicies, and web RBAC are cluster-only.

---

## Deploy to Kubernetes

The manifests in `k8s/` are the deployment target (same images, env contract, and ports as local dev). Against a local cluster that shares its image store with the build (OrbStack / Rancher Desktop):

```bash
cp .env.example .env   # Set LLM_BASE_URL, LLM_API_KEY (OpenRouter), LLM_MODEL, TODO_API_KEY (Vikunja tk_...)
make build             # Build agent-stack/<name>:local images
make up                # Sync workspace/ Markdown + deploy k8s manifests
make test              # Run ADK Web UI + Vikunja MCP + negative RBAC security checks
make ui                # Port-forward web (:3005), ADK UI (:8080/ui/) & agentgateway UI (:15000/ui)
```

Any other cluster pulls images from a registry. Point `IMAGE_PREFIX` at it (and log in with `docker login` first):

```bash
make deploy IMAGE_PREFIX=ghcr.io/you/agent-stack KUBE_CONTEXT=my-cluster PLATFORM=linux/amd64
```

`deploy` = `build` + `push` + `up`. Images are tagged with the git short SHA (with `-dirty` for uncommitted changes) and applied with `imagePullPolicy: IfNotPresent`. Override with `IMAGE_TAG=` / `PULL_POLICY=`. `KUBE_CONTEXT` applies to every `kubectl` call (`up`, `update`, `ui`, `logs`, `down`, ...). For a private registry, attach an `imagePullSecret` to the namespace's default ServiceAccount. The cluster needs a default StorageClass for the two PVCs, and a CNI that enforces NetworkPolicies.

### Useful Targets
- `make dev`: Run the stack locally with Aspire (see above).
- `make sync`: Push `workspace/*.md` edits to the live cluster (hot-reloads automatically).
- `make update`: Apply `.env`, `gateway/agentgateway-config.yaml`, and manifests + rolling-restart pods.
- `make rebuild`: Rebuild container images + `make update`.
- `make deploy`: Build, push to `IMAGE_PREFIX`, and deploy to `KUBE_CONTEXT`.
- `make reset`: Delete namespace, rebuild images, and deploy cleanly from scratch.
- `make down`: Delete the `agent-stack` namespace.
