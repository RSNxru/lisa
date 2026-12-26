# LISA · Intelligence Systems

Infraestructura privada de agentes de IA de NXRU, autoalojada. ABI, LIA, ISA, SOI y NIS son configuraciones de agente sobre el mismo núcleo.

Estado: Fases 0 y 1 (vertical slice real). Detalle verificado en [docs/STATUS.md](docs/STATUS.md); límites en [docs/LIMITATIONS.md](docs/LIMITATIONS.md).

<p align="center"><img src="docs/screenshots/recorrido.gif" alt="Recorrido por el panel de LISA con datos de demostración" width="900"></p>

## Capturas

> Capturas tomadas en un workspace de demostración con el proveedor simulado (`[MOCK]`): no hay datos ni modelos reales.

<table>
<tr><td width="50%" valign="top"><img src="docs/screenshots/control-center.jpg" alt="Control Center: ejecuciones, tokens, latencia y límites del día" width="420"><br><sub>Control Center: ejecuciones, tokens, latencia y límites del día</sub></td><td width="50%" valign="top"><img src="docs/screenshots/agent-studio.jpg" alt="Agent Studio: agentes ABI, LIA, ISA y SOI con versiones publicadas" width="420"><br><sub>Agent Studio: agentes ABI, LIA, ISA y SOI con versiones publicadas</sub></td></tr>
<tr><td width="50%" valign="top"><img src="docs/screenshots/agente.jpg" alt="Editor de agente: perfil, personalidad, modelo y publicación versionada" width="420"><br><sub>Editor de agente: perfil, personalidad, modelo y publicación versionada</sub></td><td width="50%" valign="top"><img src="docs/screenshots/conversacion.jpg" alt="Conversación con streaming y etiqueta «Simulado»" width="420"><br><sub>Conversación con streaming y etiqueta «Simulado»</sub></td></tr>
<tr><td width="50%" valign="top"><img src="docs/screenshots/model-hub.jpg" alt="Model Hub: proveedores, catálogo y tarifas" width="420"><br><sub>Model Hub: proveedores, catálogo y tarifas</sub></td><td width="50%" valign="top"><img src="docs/screenshots/auditoria.jpg" alt="Auditoría inmutable, sin secretos ni contenido de mensajes" width="420"><br><sub>Auditoría inmutable, sin secretos ni contenido de mensajes</sub></td></tr>
</table>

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
