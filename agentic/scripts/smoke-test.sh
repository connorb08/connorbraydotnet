#!/usr/bin/env bash
set -euo pipefail

NAMESPACE="${NAMESPACE:-agent-stack}"
AGENT_LOCAL_PORT="${AGENT_LOCAL_PORT:-18080}"
GATEWAY_LOCAL_PORT="${GATEWAY_LOCAL_PORT:-13000}"
TODO_TOKEN="${TODO_AGENT_TOKEN:-todo-agent-token}"
AGENT_SALT="${AGENT_TOKEN_SECRET:-local-dev-agent-token-salt-change-me}"
PLANNER_TOKEN="agent:planner_agent:${AGENT_SALT}"

PF_AGENT_PID=""
PF_GW_PID=""

cleanup() {
  if [[ -n "${PF_AGENT_PID}" ]]; then kill "${PF_AGENT_PID}" 2>/dev/null || true; fi
  if [[ -n "${PF_GW_PID}" ]]; then kill "${PF_GW_PID}" 2>/dev/null || true; fi
}
trap cleanup EXIT

log()  { printf "\n\033[1;34m==>\033[0m %s\n" "$*"; }
pass() { printf "\033[1;32m[PASS]\033[0m %s\n" "$*"; }
fail() { printf "\033[1;31m[FAIL]\033[0m %s\n" "$*"; exit 1; }

wait_for_port() {
  local url="$1"
  local label="$2"
  for _ in $(seq 1 30); do
    if curl -sS -o /dev/null --max-time 2 "${url}" 2>/dev/null; then
      return 0
    fi
    sleep 0.5
  done
  fail "Timed out waiting for ${label} at ${url}"
}

log "Starting temporary port-forwards in namespace '${NAMESPACE}'..."
kubectl -n "${NAMESPACE}" port-forward svc/core-agent "${AGENT_LOCAL_PORT}:8080" >/tmp/pf-core-agent.log 2>&1 &
PF_AGENT_PID=$!
kubectl -n "${NAMESPACE}" port-forward svc/agentgateway "${GATEWAY_LOCAL_PORT}:3000" >/tmp/pf-agentgateway.log 2>&1 &
PF_GW_PID=$!

wait_for_port "http://127.0.0.1:${AGENT_LOCAL_PORT}/api/list-apps" "core-agent ADK Web UI"
sleep 1

# ---------------------------------------------------------------------------
# 1. ADK Web UI & Markdown Workspace Discovery Check
# ---------------------------------------------------------------------------
log "1. Checking Google ADK Web UI and Markdown-defined agents/workflows..."
APPS="$(curl -fsS "http://127.0.0.1:${AGENT_LOCAL_PORT}/api/list-apps")"
echo "Loaded apps: ${APPS}"
for expected in coordinator todo_agent planner_agent daily_review; do
  echo "${APPS}" | grep -q "\"${expected}\"" || fail "Missing expected Markdown agent/workflow '${expected}' in /api/list-apps"
done
pass "All Markdown agents & workflows loaded into ADK Web UI (${APPS})"

UI_CODE="$(curl -sS -o /dev/null -w '%{http_code}' "http://127.0.0.1:${AGENT_LOCAL_PORT}/ui/")"
[[ "${UI_CODE}" == "200" || "${UI_CODE}" == "301" || "${UI_CODE}" == "302" ]] || fail "ADK Web UI /ui/ returned HTTP ${UI_CODE}"
pass "Google ADK Web UI serving at /ui/ (HTTP ${UI_CODE})"

# ---------------------------------------------------------------------------
# 2. Negative Security Tests (Credential & Tool Isolation via agentgateway)
# ---------------------------------------------------------------------------
log "2. Running Negative Security & Isolation Tests..."

AGENT_ENV="$(kubectl -n "${NAMESPACE}" get deploy core-agent -o jsonpath='{.spec.template.spec.containers[0].envFrom[*].secretRef.name}')"
if echo "${AGENT_ENV}" | grep -Eq 'todo-mcp-secrets'; then
  fail "core-agent mounts todo-mcp-secrets directly!"
fi
pass "core-agent Deployment mounts ONLY core-agent-secrets (no Vikunja API key)"

NP_COUNT="$(kubectl -n "${NAMESPACE}" get networkpolicy --no-headers | wc -l | tr -d ' ')"
[[ "${NP_COUNT}" -ge 4 ]] || fail "Expected >= 4 NetworkPolicies in ${NAMESPACE}, found ${NP_COUNT}"
pass "Found ${NP_COUNT} NetworkPolicies in ${NAMESPACE}"

# Helper: perform stateful MCP Streamable HTTP handshake (initialize -> tools/list)
mcp_tools_list() {
  local auth_header="${1:-}"
  local hdr_file
  hdr_file="$(mktemp)"
  local auth_args=()
  if [[ -n "${auth_header}" ]]; then
    auth_args=(-H "Authorization: ${auth_header}")
  fi

  curl -sS -D "${hdr_file}" -o /dev/null -X POST "http://127.0.0.1:${GATEWAY_LOCAL_PORT}/mcp" \
    ${auth_args[@]+"${auth_args[@]}"} \
    -H "Content-Type: application/json" \
    -H "Accept: application/json, text/event-stream" \
    -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"smoke-test","version":"1.0"}}}'

  local sid
  sid="$(awk 'BEGIN{IGNORECASE=1} /^mcp-session-id:/ {gsub("\r","",$2); print $2; exit}' "${hdr_file}")"
  rm -f "${hdr_file}"

  local sid_args=()
  if [[ -n "${sid}" ]]; then
    sid_args=(-H "Mcp-Session-Id: ${sid}")
  fi

  curl -sS -X POST "http://127.0.0.1:${GATEWAY_LOCAL_PORT}/mcp" \
    ${auth_args[@]+"${auth_args[@]}"} \
    ${sid_args[@]+"${sid_args[@]}"} \
    -H "Content-Type: application/json" \
    -H "Accept: application/json, text/event-stream" \
    -d '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'
}

UNAUTH_BODY="$(mcp_tools_list "")"
echo "${UNAUTH_BODY}" | grep -q '"tools":\[\]' || fail "Unauthenticated MCP request leaked tools: ${UNAUTH_BODY}"
pass "Unauthenticated MCP tools/list returned zero tools"

WRONG_BODY="$(mcp_tools_list "Bearer invalid-token")"
echo "${WRONG_BODY}" | grep -q '"tools":\[\]' || fail "Invalid token leaked tools: ${WRONG_BODY}"
pass "Invalid Bearer token returned zero tools"

TODO_LIST="$(mcp_tools_list "Bearer ${TODO_TOKEN}")"
echo "todo_agent tools/list (truncated): $(echo "${TODO_LIST}" | head -c 350)"
if echo "${TODO_LIST}" | grep -q '"tools":\[\]'; then
  fail "todo_agent got empty tools list — check TODO_API_KEY & LIST_WRITE_KEY"
fi
echo "${TODO_LIST}" | grep -q 'add_item' || fail "todo_agent (escalated to list:write) missing add_item tool!"
echo "${TODO_LIST}" | grep -q 'read_list' || fail "todo_agent missing read_list tool!"
echo "${TODO_LIST}" | grep -q 'do_action' || fail "todo_agent missing Vikunja do_action tool!"
pass "todo_agent (todo:write + list:write escalation) sees Vikunja + read_list + add_item"

PLANNER_LIST="$(mcp_tools_list "Bearer ${PLANNER_TOKEN}")"
echo "planner_agent tools/list (truncated): $(echo "${PLANNER_LIST}" | head -c 350)"
echo "${PLANNER_LIST}" | grep -q 'read_list' || fail "planner_agent (list:read via list-reader skill) missing read_list tool!"
if echo "${PLANNER_LIST}" | grep -Eq 'add_item|do_action'; then
  fail "SECURITY BREACH: planner_agent (list:read only) saw write/Vikunja tools: ${PLANNER_LIST}"
fi
pass "planner_agent (list:read via skill) sees ONLY read_list (no add_item, no Vikunja)"

# ---------------------------------------------------------------------------
# 3. End-to-End ADK REST API Turn (coordinator -> todo_agent -> Vikunja)
# ---------------------------------------------------------------------------
log "3. Creating ADK session and invoking coordinator -> todo_agent..."
SESS_ID="smoke-$(date +%s)"
curl -fsS -X POST "http://127.0.0.1:${AGENT_LOCAL_PORT}/api/apps/coordinator/users/smoke/sessions/${SESS_ID}" \
  -H "Content-Type: application/json" \
  -d '{}' >/dev/null

RUN_HTTP="$(curl -sS -w '\n%{http_code}' -X POST "http://127.0.0.1:${AGENT_LOCAL_PORT}/api/run" \
  -H "Content-Type: application/json" \
  -d "{
    \"appName\": \"coordinator\",
    \"userId\": \"smoke\",
    \"sessionId\": \"${SESS_ID}\",
    \"newMessage\": {
      \"role\": \"user\",
      \"parts\": [{\"text\": \"List my Vikunja projects briefly.\"}]
    }
  }")"
RUN_CODE="$(echo "${RUN_HTTP}" | tail -n1)"
RUN_BODY="$(echo "${RUN_HTTP}" | sed '$d')"
echo "HTTP ${RUN_CODE} (truncated): $(echo "${RUN_BODY}" | head -c 600)"
[[ "${RUN_CODE}" == "200" ]] || fail "POST /api/run failed with HTTP ${RUN_CODE}"
pass "ADK coordinator -> todo_agent -> Vikunja E2E run succeeded"

log "All ADK Web UI, Markdown workspace, and security isolation tests PASSED!"
