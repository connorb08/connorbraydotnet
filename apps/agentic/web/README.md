# Agent Stack Web App (`web/`)

Starter directory for a custom **React Router v7** frontend layered on top of `core-agent` and `agentgateway`.

## Planned Endpoints to Consume
- **ADK REST API (`core-agent` `:8080/api`)**:
  - `GET /api/list-apps` — discover all Markdown agents & workflows
  - `POST /api/apps/{app}/users/{user}/sessions/{session}` — create/load sessions
  - `POST /api/run` / `POST /api/run_sse` — chat & stream agent turns
  - `GET /api/apps/{app}/users/{user}/sessions/{session}/artifacts/{name}` — direct artifact downloads
- **agentgateway (`:15000` / `:4000` / `:3000`)**:
  - MCP & LLM policy observability and playground

## Initialize Later
```bash
cd web
npm install
npm run dev
```
