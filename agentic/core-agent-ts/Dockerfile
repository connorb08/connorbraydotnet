# syntax=docker/dockerfile:1

FROM oven/bun:1-alpine AS deps
WORKDIR /repo

COPY package.json bun.lock ./
COPY packages/secrets/package.json ./packages/secrets/
COPY packages/resources/package.json ./packages/resources/
COPY packages/auth/package.json ./packages/auth/
COPY core-agent-ts/package.json ./core-agent-ts/
COPY plugins/list-mcp/package.json ./plugins/list-mcp/
COPY web/package.json ./web/

RUN bun install --frozen-lockfile --production --ignore-scripts

COPY packages ./packages
COPY core-agent-ts/tsconfig.json ./core-agent-ts/
COPY core-agent-ts/src ./core-agent-ts/src

FROM oven/bun:1-alpine AS runner
WORKDIR /repo/core-agent-ts

COPY --from=deps /repo/package.json /repo/package.json
COPY --from=deps /repo/node_modules /repo/node_modules
COPY --from=deps /repo/packages /repo/packages
COPY --from=deps /repo/core-agent-ts /repo/core-agent-ts

EXPOSE 8080
USER 65532:65532
ENTRYPOINT ["bun", "run", "src/index.ts"]
