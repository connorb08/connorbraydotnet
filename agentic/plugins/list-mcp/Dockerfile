# syntax=docker/dockerfile:1

FROM oven/bun:1-alpine AS builder
WORKDIR /repo

COPY package.json bun.lock ./
COPY packages/secrets/package.json ./packages/secrets/
COPY packages/resources/package.json ./packages/resources/
COPY packages/auth/package.json ./packages/auth/
COPY core-agent-ts/package.json ./core-agent-ts/
COPY plugins/list-mcp/package.json ./plugins/list-mcp/
COPY web/package.json ./web/

RUN bun install --frozen-lockfile --ignore-scripts

COPY plugins/list-mcp ./plugins/list-mcp
WORKDIR /repo/plugins/list-mcp
RUN bun run build

FROM oven/bun:1-alpine
WORKDIR /repo/plugins/list-mcp
ENV NODE_ENV=production

COPY --from=builder /repo/node_modules /repo/node_modules
COPY --from=builder /repo/plugins/list-mcp/node_modules ./node_modules
COPY --from=builder /repo/plugins/list-mcp/package.json ./package.json
COPY --from=builder /repo/plugins/list-mcp/dist ./dist

USER 1000:1000
EXPOSE 3002
CMD ["bun", "run", "dist/index.js"]
