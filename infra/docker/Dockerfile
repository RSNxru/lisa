# syntax=docker/dockerfile:1.7
# ─────────────────────────────────────────────────────────────
# LISA · imágenes de producción (multi-target: api, worker, web)
#   docker build -f infra/docker/Dockerfile --target api    -t lisa-api .
#   docker build -f infra/docker/Dockerfile --target worker -t lisa-worker .
#   docker build -f infra/docker/Dockerfile --target web    -t lisa-web .
# Todas corren como usuario no root (node, uid 1000) y sin herramientas de build.
# ─────────────────────────────────────────────────────────────

ARG NODE_IMAGE=node:24-bookworm-slim

FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    NEXT_TELEMETRY_DISABLED=1 \
    CI=true
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
WORKDIR /repo

# ── dependencias (capa cacheable: solo manifiestos) ──
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
COPY packages/config/package.json packages/config/
COPY packages/contracts/package.json packages/contracts/
COPY packages/db/package.json packages/db/
COPY packages/domain/package.json packages/domain/
COPY packages/providers/package.json packages/providers/
COPY packages/runtime/package.json packages/runtime/
COPY packages/security/package.json packages/security/
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile

# ── build ──
FROM deps AS build
COPY . .
RUN pnpm --filter @lisa/api --filter @lisa/worker --filter @lisa/web build
# Dependencias de producción aisladas por app (sin devDependencies).
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter @lisa/api deploy --prod --legacy /out/api && \
    pnpm --filter @lisa/worker deploy --prod --legacy /out/worker

# ── api (incluye migraciones y CLI de bootstrap) ──
FROM ${NODE_IMAGE} AS api
ENV NODE_ENV=production \
    LISA_API_HOST=0.0.0.0 \
    LISA_API_PORT=4310 \
    LISA_MIGRATIONS_DIR=/app/migrations
WORKDIR /app
COPY --from=build --chown=node:node /out/api/node_modules ./node_modules
COPY --from=build --chown=node:node /out/api/package.json ./package.json
COPY --from=build --chown=node:node /repo/apps/api/dist ./dist
COPY --from=build --chown=node:node /repo/packages/db/migrations ./migrations
USER node
EXPOSE 4310
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4310/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--enable-source-maps", "dist/server.js"]

# ── worker ──
FROM ${NODE_IMAGE} AS worker
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out/worker/node_modules ./node_modules
COPY --from=build --chown=node:node /out/worker/package.json ./package.json
COPY --from=build --chown=node:node /repo/apps/worker/dist ./dist
USER node
CMD ["node", "--enable-source-maps", "dist/main.js"]

# ── web (Next.js standalone) ──
FROM ${NODE_IMAGE} AS web
ENV NODE_ENV=production \
    HOSTNAME=0.0.0.0 \
    PORT=4300 \
    NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 4300
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4300/login').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/web/server.js"]
