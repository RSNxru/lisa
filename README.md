# LISA · Intelligence Systems

Infraestructura privada de agentes de IA de NXRU, autoalojada. ABI, LIA, ISA, SOI y NIS son configuraciones de agente sobre el mismo núcleo.

Estado: Fases 0 y 1 (vertical slice real). Detalle verificado en [docs/STATUS.md](docs/STATUS.md); límites en [docs/LIMITATIONS.md](docs/LIMITATIONS.md).

## Stack

TypeScript strict, pnpm workspaces · API Fastify 5 + Zod (OpenAPI en `docs/api/openapi.json`) · Worker BullMQ · PostgreSQL 17 (pgvector) + Drizzle · Redis 7 · Panel Next.js 16 + Tailwind 4 · Docker Compose + Caddy.

```
apps/api        API REST /v1, auth, RBAC, SSE
apps/worker     ejecución de agentes (cola, cancelación, heartbeat, reaper)
apps/web        panel (Control Center, Agent Studio, Conversaciones, Model Hub, Ejecuciones, Auditoría)
packages/       config · contracts · db · domain · providers · runtime · security
infra/          compose dev/prod, Dockerfile, Caddyfile
docs/           estado, roadmap, seguridad, despliegue, pruebas, ADRs, diseño
```

## Desarrollo local

Requisitos: Node 24, pnpm 10, Docker.

```powershell
pnpm install
pnpm dev:infra      # Postgres 127.0.0.1:45432 y Redis 127.0.0.1:46379
pnpm dev:setup      # crea .env con clave maestra nueva, migra, crea admin y proveedor mock
pnpm dev:api        # http://127.0.0.1:4310
pnpm dev:worker
pnpm dev:web        # http://127.0.0.1:4300
```

La cuenta de desarrollo queda en `infra/dev/dev-credentials.local` (gitignored). El proveedor mock responde con texto marcado `[MOCK]`, sin red ni coste.

## Verificación

```powershell
pnpm check          # lint, formato, typecheck, tests unit + integración, build
pnpm test:e2e       # requiere el stack en marcha (ver docs/TESTING.md)
```

## Producción

Ver [docs/DEPLOY.md](docs/DEPLOY.md). No se despliega nada sin autorización explícita.

## Reglas del repositorio

[CLAUDE.md](CLAUDE.md) (reglas permanentes), [LISA_Prompt_Maestro_Claude.md](LISA_Prompt_Maestro_Claude.md) (visión y fases), [docs/LISA_DESIGN.md](docs/LISA_DESIGN.md) (norma visual), skills en `.claude/skills/`. Los PNG de `brand/` son originales y no se modifican.
