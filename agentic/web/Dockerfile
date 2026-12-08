# syntax=docker/dockerfile:1

FROM oven/bun:1-alpine AS builder
WORKDIR /workspace/agentic

COPY package.json bun.lock ./
COPY packages/secrets/package.json ./packages/secrets/
COPY packages/resources/package.json ./packages/resources/
COPY packages/auth/package.json ./packages/auth/
COPY core-agent-ts/package.json ./core-agent-ts/
COPY plugins/list-mcp/package.json ./plugins/list-mcp/
COPY web/package.json ./web/

RUN bun install --frozen-lockfile --ignore-scripts \
  && ln -s /workspace/agentic/web/node_modules /workspace/node_modules

COPY --from=components src /workspace/packages/components/src
COPY --from=themes src /workspace/packages/themes/src
COPY --from=themes theme.css /workspace/packages/themes/theme.css
COPY packages ./packages
COPY web ./web

WORKDIR /workspace/agentic/web
RUN bun run build

FROM oven/bun:1-alpine
WORKDIR /repo/web
ENV NODE_ENV=production
ENV PORT=3005

COPY --from=builder /workspace/agentic/package.json /repo/package.json
COPY --from=builder /workspace/agentic/node_modules /repo/node_modules
COPY --from=builder /workspace/agentic/packages /repo/packages
COPY --from=builder /workspace/agentic/web/package.json ./package.json
COPY --from=builder /workspace/agentic/web/node_modules ./node_modules
COPY --from=builder /workspace/agentic/web/build ./build

USER 65532:65532
EXPOSE 3005
CMD ["bun", "x", "react-router-serve", "./build/server/index.js"]
