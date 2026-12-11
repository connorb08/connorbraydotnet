# syntax=docker/dockerfile:1
# Build context: the monorepo root (`make build` in apps/agentic passes it).

# Only the files `bun install` reads, so the install layer stays cached until a manifest changes.
FROM oven/bun:1-alpine AS manifests
WORKDIR /src
COPY . .
RUN mkdir /out && cp package.json bun.lock bunfig.toml /out/ \
	&& find . -name package.json -not -path '*/node_modules/*' -not -path ./package.json \
		-exec sh -c 'mkdir -p "/out/$(dirname "$1")" && cp "$1" "/out/$1"' _ {} \;

FROM oven/bun:1-alpine AS builder
WORKDIR /repo
COPY --from=manifests /out ./
RUN bun install --frozen-lockfile --ignore-scripts --filter @agent-stack/web
# web and the shared packages it builds from source
COPY tsconfig.base.json ./
COPY packages/components ./packages/components
COPY packages/themes ./packages/themes
COPY packages/types ./packages/types
COPY apps/agentic/packages ./apps/agentic/packages
COPY apps/agentic/web ./apps/agentic/web
WORKDIR /repo/apps/agentic/web
RUN bun run build

# Runtime: production deps only (the server bundle inlines workspace packages)
FROM oven/bun:1-alpine AS prod-deps
WORKDIR /repo
COPY --from=manifests /out ./
RUN bun install --frozen-lockfile --production --ignore-scripts --filter @agent-stack/web

FROM oven/bun:1-alpine AS runner
WORKDIR /repo
ENV NODE_ENV=production
ENV PORT=3005
COPY --from=prod-deps /repo ./
COPY --from=builder /repo/apps/agentic/web/build ./apps/agentic/web/build

WORKDIR /repo/apps/agentic/web
USER 65532:65532
EXPOSE 3005
CMD ["bun", "x", "react-router-serve", "./build/server/index.js"]
