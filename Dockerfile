# Stage 1: Build frontend + bundle server-node
FROM node:24-alpine AS builder
WORKDIR /app

RUN corepack enable

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/engine/package.json ./packages/engine/
COPY packages/db/package.json ./packages/db/
COPY packages/api/package.json ./packages/api/
COPY apps/server-node/package.json ./apps/server-node/
COPY apps/server-cf/package.json ./apps/server-cf/
COPY apps/web/package.json ./apps/web/

RUN pnpm install --frozen-lockfile

COPY packages ./packages
COPY apps/server-node ./apps/server-node
COPY apps/web ./apps/web

RUN pnpm --filter @subdeck/web build && pnpm --filter @subdeck/server-node build

# Stage 2: Minimal Node 24 Alpine runtime (~40-60MB RAM)
FROM node:24-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    DB_PATH=/data/subdeck.db \
    WEB_DIST_DIR=/app/web/dist

COPY --from=builder /app/apps/server-node/dist/index.mjs ./server.mjs
COPY --from=builder /app/apps/web/dist ./web/dist

RUN mkdir -p /data && chown -R node:node /app /data
USER node

VOLUME ["/data"]
EXPOSE 3000

CMD ["node", "server.mjs"]
