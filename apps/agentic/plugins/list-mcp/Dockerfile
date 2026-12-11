# syntax=docker/dockerfile:1
# Build context: the monorepo root (`make build` in apps/agentic passes it).

# Only the files `bun install` reads, so the install layer stays cached until a manifest changes.
FROM oven/bun:1-alpine AS manifests
WORKDIR /src
COPY . .
RUN mkdir /out && cp package.json bun.lock bunfig.toml /out/ \
	&& find . -name package.json -not -path '*/node_modules/*' -not -path ./package.json \
		-exec sh -c 'mkdir -p "/out/$(dirname "$1")" && cp "$1" "/out/$1"' _ {} \;

FROM oven/bun:1-alpine AS deps
WORKDIR /repo
COPY --from=manifests /out ./
RUN bun install --frozen-lockfile --production --ignore-scripts --filter @agent-stack/list-mcp

FROM oven/bun:1-alpine AS runner
WORKDIR /repo
ENV NODE_ENV=production
COPY --from=deps /repo ./
COPY tsconfig.base.json ./
COPY apps/agentic/plugins/list-mcp/src ./apps/agentic/plugins/list-mcp/src

WORKDIR /repo/apps/agentic/plugins/list-mcp
USER 1000:1000
EXPOSE 3002
CMD ["bun", "run", "src/index.ts"]
