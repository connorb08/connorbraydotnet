SHELL := /usr/bin/env bash
NAMESPACE ?= agent-stack
# Images build from the monorepo root so they can install from its bun.lock and shared packages.
MONOREPO_ROOT := ../..

# Auto-detect container runtime (nerdctl for Rancher Desktop containerd, docker for OrbStack/dockerd)
CONTAINER_RUNTIME ?= $(shell if command -v nerdctl >/dev/null 2>&1 && nerdctl -n k8s.io info >/dev/null 2>&1; then echo nerdctl; else echo docker; fi)

ifeq ($(CONTAINER_RUNTIME),nerdctl)
  BUILD_CMD := nerdctl -n k8s.io build
  PUSH_CMD := nerdctl -n k8s.io push
else
  BUILD_CMD := docker build
  PUSH_CMD := docker push
endif

# Target cluster. Defaults suit a local cluster (OrbStack / Rancher Desktop) that
# shares the image store, using `agent-stack/<name>:local` images with
# imagePullPolicy Never. For any other cluster, push to a registry:
#   make deploy IMAGE_PREFIX=ghcr.io/you/agent-stack KUBE_CONTEXT=my-cluster PLATFORM=linux/amd64
KUBE_CONTEXT ?=
KUBECTL := kubectl$(if $(KUBE_CONTEXT), --context $(KUBE_CONTEXT))
IMAGE_PREFIX ?= agent-stack
ifeq ($(IMAGE_PREFIX),agent-stack)
  IMAGE_TAG ?= local
  PULL_POLICY ?= Never
else
  IMAGE_TAG ?= $(shell git rev-parse --short HEAD)$(shell git diff --quiet HEAD -- . 2>/dev/null || echo -dirty)
  PULL_POLICY ?= IfNotPresent
endif
PLATFORM ?=
BUILD := $(BUILD_CMD)$(if $(PLATFORM), --platform $(PLATFORM))
IMAGES := core-agent git-sync web list-mcp

# Apply a manifest with its agent-stack/<name>:local images swapped for IMAGE_PREFIX/IMAGE_TAG.
apply_manifest = sed \
	-e 's|image: agent-stack/\([a-z0-9-]*\):local|image: $(IMAGE_PREFIX)/\1:$(IMAGE_TAG)|' \
	-e 's|imagePullPolicy: Never|imagePullPolicy: $(PULL_POLICY)|' \
	$(1) | $(KUBECTL) apply -f -

.PHONY: help dev build push deploy compile-policy sync up update rebuild reset test test-unit ui down status logs

help: ## Show available make targets
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-10s\033[0m %s\n", $$1, $$2}'

dev: ## Run the whole stack locally with Aspire (dashboard, hot reload; no cluster or containers)
	cd apphost && aspire run

build: ## Build core-agent, git-sync, web, and list-mcp images as $(IMAGE_PREFIX)/<name>:$(IMAGE_TAG)
	@echo "==> Building images using $(CONTAINER_RUNTIME) ($(BUILD))..."
	$(BUILD) -t $(IMAGE_PREFIX)/core-agent:$(IMAGE_TAG) -f core-agent-ts/Dockerfile $(MONOREPO_ROOT)
	$(BUILD) -t $(IMAGE_PREFIX)/git-sync:$(IMAGE_TAG) ./scripts/git-sync
	$(BUILD) -t $(IMAGE_PREFIX)/web:$(IMAGE_TAG) -f web/Dockerfile $(MONOREPO_ROOT)
	$(BUILD) -t $(IMAGE_PREFIX)/list-mcp:$(IMAGE_TAG) -f plugins/list-mcp/Dockerfile $(MONOREPO_ROOT)
	@echo "==> All images built successfully."

push: ## Push images to the registry in IMAGE_PREFIX (not needed for a local cluster)
	@if [ "$(IMAGE_PREFIX)" = "agent-stack" ]; then echo "Set IMAGE_PREFIX to a registry path, e.g. IMAGE_PREFIX=ghcr.io/you/agent-stack"; exit 1; fi
	@for image in $(IMAGES); do $(PUSH_CMD) $(IMAGE_PREFIX)/$$image:$(IMAGE_TAG) || exit 1; done

deploy: build push up ## Build, push, and deploy to KUBE_CONTEXT (set IMAGE_PREFIX to your registry)

compile-policy: ## Auto-compile workspace/resources.yaml + CASL permissions -> gateway/agentgateway-config.yaml
	@bun run scripts/compile-gateway-policy.ts

sync: compile-policy ## Compile permissions & hot-sync workspace/ (SOUL, MEMORY, resources, agents, skills, workflows)
	@echo "==> Syncing workspace/ files into Kubernetes ConfigMaps..."
	$(KUBECTL) apply -f k8s/00-namespace.yaml
	$(KUBECTL) -n $(NAMESPACE) create configmap workspace-root \
		--from-file=SOUL.md=workspace/SOUL.md \
		--from-file=MEMORY.md=workspace/MEMORY.md \
		--from-file=resources.yaml=workspace/resources.yaml \
		--from-file=providers.yaml=workspace/providers.yaml \
		--dry-run=client -o yaml | $(KUBECTL) apply -f -
	$(KUBECTL) -n $(NAMESPACE) create configmap workspace-agents \
		--from-file=workspace/agents \
		--dry-run=client -o yaml | $(KUBECTL) apply -f -
	$(KUBECTL) -n $(NAMESPACE) create configmap workspace-skills \
		--from-file=workspace/skills \
		--dry-run=client -o yaml | $(KUBECTL) apply -f -
	$(KUBECTL) -n $(NAMESPACE) create configmap workspace-workflows \
		--from-file=workspace/workflows \
		--dry-run=client -o yaml | $(KUBECTL) apply -f -
	@echo "==> Workspace synced! core-agent hot-reloads Markdown changes automatically (no rebuild needed)."

up: sync ## Deploy all Kubernetes manifests and Markdown workspace into cluster
	@echo "==> Deploying base manifests..."
	$(KUBECTL) apply -f k8s/01-configmap.yaml
	@echo "==> Syncing gateway/agentgateway-config.yaml into ConfigMap..."
	$(KUBECTL) -n $(NAMESPACE) create configmap agentgateway-config-template \
		--from-file=agentgateway-config.yaml=gateway/agentgateway-config.yaml \
		--dry-run=client -o yaml | $(KUBECTL) apply -f -
	$(KUBECTL) apply -f k8s/02-secrets.yaml
	@if [ -f .env ]; then \
		echo "==> Applying overrides from local .env file..."; \
		set -a && source .env && set +a && \
		$(KUBECTL) -n $(NAMESPACE) create secret generic core-agent-secrets \
			--from-literal=LLM_API_KEY="$${LLM_API_KEY:-replace-with-your-llm-api-key}" \
			--from-literal=OPENROUTER_API_KEY="$${OPENROUTER_API_KEY:-$${LLM_API_KEY:-}}" \
			--from-literal=OPENAI_API_KEY="$${OPENAI_API_KEY:-}" \
			--from-literal=GEMINI_API_KEY="$${GEMINI_API_KEY:-}" \
			--from-literal=OLLAMA_API_KEY="$${OLLAMA_API_KEY:-ollama}" \
			--from-literal=TODO_AGENT_TOKEN="$${TODO_AGENT_TOKEN:-todo-agent-token}" \
			--from-literal=AGENT_TOKEN_SECRET="$${AGENT_TOKEN_SECRET:-local-dev-agent-token-salt-change-me}" \
			--from-literal=TELEGRAM_BOT_TOKEN="$${TELEGRAM_BOT_TOKEN:-}" \
			--dry-run=client -o yaml | $(KUBECTL) apply -f - && \
		$(KUBECTL) -n $(NAMESPACE) create secret generic vault-secrets \
			--from-literal=VAULT_MASTER_KEY="$${VAULT_MASTER_KEY:-local-dev-vault-master-key-change-me}" \
			--dry-run=client -o yaml | $(KUBECTL) apply -f - && \
		$(KUBECTL) -n $(NAMESPACE) create secret generic space-secrets \
			--from-literal=SPACE_ENDPOINT="$${SPACE_ENDPOINT:-}" \
			--from-literal=SPACE_BUCKET="$${SPACE_BUCKET:-}" \
			--from-literal=SPACE_REGION="$${SPACE_REGION:-auto}" \
			--from-literal=SPACE_ACCESS_KEY_ID="$${SPACE_ACCESS_KEY_ID:-}" \
			--from-literal=SPACE_SECRET_ACCESS_KEY="$${SPACE_SECRET_ACCESS_KEY:-}" \
			--from-literal=SPACE_PUBLIC_URL="$${SPACE_PUBLIC_URL:-}" \
			--from-literal=SPACE_AUTO_UPLOAD="$${SPACE_AUTO_UPLOAD:-false}" \
			--dry-run=client -o yaml | $(KUBECTL) apply -f - && \
		$(KUBECTL) -n $(NAMESPACE) create secret generic todo-mcp-secrets \
			--from-literal=TODO_API_KEY="$${TODO_API_KEY:-tk_replace-with-your-vikunja-mcp-token}" \
			--dry-run=client -o yaml | $(KUBECTL) apply -f - && \
		$(KUBECTL) -n $(NAMESPACE) create secret generic list-mcp-secrets \
			--from-literal=LIST_READ_KEY="$${LIST_READ_KEY:-list-read-secret}" \
			--from-literal=LIST_WRITE_KEY="$${LIST_WRITE_KEY:-list-write-secret}" \
			--dry-run=client -o yaml | $(KUBECTL) apply -f - && \
		$(KUBECTL) -n $(NAMESPACE) create secret generic git-sync-secrets \
			--from-literal=SESSION_KEY="$${SESSION_KEY:-0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef}" \
			--from-literal=GIT_SYNC_REPO="$${GIT_SYNC_REPO:-}" \
			--from-literal=GIT_SYNC_BRANCH="$${GIT_SYNC_BRANCH:-main}" \
			--from-literal=GIT_SYNC_TOKEN="$${GIT_SYNC_TOKEN:-}" \
			--from-literal=GIT_SYNC_INTERVAL="$${GIT_SYNC_INTERVAL:-30}" \
			--from-literal=GIT_SYNC_AUTHOR_NAME="$${GIT_SYNC_AUTHOR_NAME:-agent-stack-sync}" \
			--from-literal=GIT_SYNC_AUTHOR_EMAIL="$${GIT_SYNC_AUTHOR_EMAIL:-agent-sync@local.dev}" \
			--dry-run=client -o yaml | $(KUBECTL) apply -f - && \
		$(KUBECTL) -n $(NAMESPACE) patch configmap core-agent-config --type merge -p "{\"data\":{\"LLM_PROVIDER\":\"$${LLM_PROVIDER:-openai}\",\"LLM_BASE_URL\":\"$${LLM_BASE_URL:-https://openrouter.ai/api/v1}\",\"LLM_MODEL\":\"$${LLM_MODEL:-openai/gpt-4o-mini}\"}}"; \
	fi
	$(KUBECTL) -n $(NAMESPACE) delete deploy,svc,secret calendar-mcp calendar-mcp-secrets --ignore-not-found
	$(KUBECTL) -n $(NAMESPACE) delete deploy,svc todo-mcp --ignore-not-found
	$(KUBECTL) -n $(NAMESPACE) delete networkpolicy calendar-mcp-policy todo-mcp-policy --ignore-not-found
	$(KUBECTL) apply -f k8s/08-git-sync-scripts.yaml
	$(call apply_manifest,k8s/09-web.yaml)
	$(call apply_manifest,k8s/04-list-mcp.yaml)
	$(call apply_manifest,k8s/05-agentgateway.yaml)
	$(call apply_manifest,k8s/06-core-agent.yaml)
	$(KUBECTL) apply -f k8s/07-networkpolicies.yaml
	@echo "==> Waiting for deployments in $(NAMESPACE) to become Ready..."
	$(KUBECTL) -n $(NAMESPACE) rollout status deploy/list-mcp --timeout=90s
	$(KUBECTL) -n $(NAMESPACE) rollout status deploy/agentgateway --timeout=90s
	$(KUBECTL) -n $(NAMESPACE) rollout status deploy/core-agent --timeout=90s
	$(KUBECTL) -n $(NAMESPACE) rollout status deploy/web --timeout=90s
	@$(KUBECTL) -n $(NAMESPACE) get pods,svc,networkpolicy

update: up ## Apply config/workspace/manifest changes and rolling-restart all pods in place
	@echo "==> Restarting all deployments in $(NAMESPACE)..."
	$(KUBECTL) -n $(NAMESPACE) rollout restart deployment
	$(KUBECTL) -n $(NAMESPACE) rollout status deploy/list-mcp --timeout=90s
	$(KUBECTL) -n $(NAMESPACE) rollout status deploy/agentgateway --timeout=90s
	$(KUBECTL) -n $(NAMESPACE) rollout status deploy/core-agent --timeout=90s
	$(KUBECTL) -n $(NAMESPACE) rollout status deploy/web --timeout=90s
	@$(KUBECTL) -n $(NAMESPACE) get pods

rebuild: build update ## Rebuild images, apply manifests, and rolling-restart all pods

reset: down build up ## Tear down namespace, rebuild images, and deploy from scratch

test-unit: ## Run unit tests and typecheck all agentic projects (tsc -b)
	bun test packages/ core-agent-ts/tests/
	bun run typecheck

test: ## Run E2E ADK Web UI / agent routing and negative RBAC/isolation security tests
	@chmod +x scripts/smoke-test.sh
	@if [ -f .env ]; then set -a && source .env && set +a && ./scripts/smoke-test.sh; else ./scripts/smoke-test.sh; fi

ui: ## Port-forward React Router Web UI (:3005), ADK UI (:8080/ui/), agentgateway UI (:15000/ui), MCP (:3000), LLM (:4000)
	@echo "==> Port-forwarding:"
	@echo "    - React Router Web UI:    http://localhost:3005"
	@echo "    - Google ADK Dev UI:      http://localhost:8080/ui/"
	@echo "    - agentgateway Admin UI:  http://localhost:15000/ui"
	@echo "    - agentgateway MCP:       http://localhost:3000/mcp"
	@echo "    - agentgateway LLM:       http://localhost:4000/v1/chat/completions"
	@echo "    Press Ctrl+C to stop."
	@trap 'kill 0' EXIT INT TERM; \
		$(KUBECTL) -n $(NAMESPACE) port-forward svc/web 3005:3005 & \
		$(KUBECTL) -n $(NAMESPACE) port-forward svc/agentgateway 15000:15000 3000:3000 4000:4000 & \
		$(KUBECTL) -n $(NAMESPACE) port-forward svc/core-agent 8080:8080 & \
		wait

status: ## Show pod status and resource consumption in agent-stack
	$(KUBECTL) -n $(NAMESPACE) get pods,svc,networkpolicy -o wide
	@$(KUBECTL) -n $(NAMESPACE) top pods 2>/dev/null || true

logs: ## Tail logs from all agent-stack workloads
	$(KUBECTL) -n $(NAMESPACE) logs -l 'tier in (agent,gateway,mcp-plugin)' --all-containers=true --prefix=true -f --tail=50

down: ## Tear down the agent-stack namespace cleanly
	@echo "==> Deleting namespace $(NAMESPACE)..."
	$(KUBECTL) delete namespace $(NAMESPACE) --ignore-not-found --wait=true
	@echo "==> Clean teardown complete."
