# ADR-0001 — Stack y arquitectura base

- Estado: Aceptada
- Fecha: 2026-12-19
- Skills aplicadas: lisa-architecture, lisa-ops

## Contexto

El repositorio estaba vacío salvo el starter kit (prompt maestro, CLAUDE.md, skills, diseño y `brand/`).
No hay stack previo que conservar. Objetivo: Fases 0–1 (fundamento + vertical slice real) desplegables
más adelante en un VPS Linux compartido sin GPU (8 vCPU / 24 GB).

Entorno de desarrollo verificado: Node 24.15, pnpm 10.28, Docker 29.5 / Compose 5.1, Windows 10.

## Decisión

Monorepo TypeScript con **pnpm workspaces** (sin Turborepo: con 3 apps y 6 paquetes no aporta todavía).

| Capa            | Elección                                                                             | Motivo                                                                                             |
| --------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| Lenguaje        | TypeScript 6.0 strict                                                                | TS 7 aún no es compatible con typescript-eslint (`<6.1.0`).                                        |
| API             | Fastify 5 + Zod 4 + `fastify-type-provider-zod`                                      | Validación de entrada/salida tipada y OpenAPI generado desde los mismos schemas.                   |
| Web             | Next.js 16 (App Router) + React 19 + Tailwind 4 + Radix + TanStack Query             | Panel privado; las llamadas pasan por `/api/*` en el mismo origen (cookies first-party, sin CORS). |
| Worker          | Proceso Node separado + BullMQ (Redis)                                               | Las ejecuciones de modelo no bloquean la API y pueden escalarse/reiniciarse aparte.                |
| Datos           | PostgreSQL 17 + pgvector (imagen `pgvector/pgvector:pg17`)                           | Fuente de verdad única; pgvector queda listo para Fase 2.                                          |
| ORM/migraciones | Drizzle ORM + drizzle-kit (SQL generado y versionado)                                | SQL explícito, migraciones legibles, sin runtime pesado. Un solo ORM.                              |
| Driver          | `postgres` (postgres.js)                                                             | Pool simple, buen soporte de transacciones.                                                        |
| Logs            | pino con `redact`                                                                    | Logging estructurado JSON, redacción de secretos centralizada.                                     |
| Tests           | Vitest (unit + integración contra Postgres/Redis reales aislados) + Playwright (E2E) |                                                                                                    |
| Build           | tsup para api/worker (empaqueta los paquetes internos), `next build` para web        | Los paquetes internos exportan TS fuente ("just-in-time packages").                                |

### Estructura

```text
apps/api       Fastify: auth, REST /v1, SSE, autorización
apps/worker    Ejecución de runs (BullMQ), reconciliación y reaper
apps/web       Panel Next.js (Control Center, Agent Studio, Model Hub, chat)
packages/config     Validación de variables de entorno (Zod)
packages/contracts  DTOs y schemas de API compartidos web/api
packages/domain     Roles/permisos, config de agente, personalidad, estados de run, plantillas
packages/db         Esquema Drizzle, cliente, migraciones SQL, repositorios con workspace obligatorio
packages/providers  Interfaz LLM, adaptador OpenAI-compatible (real), mock etiquetado, guardia SSRF
packages/runtime    Context builder determinista y ejecutor de runs
infra/              Compose dev/prod, Dockerfiles, Caddy
```

`packages/ui` y `packages/testing` no se crean aún: los tokens viven en `apps/web` hasta que exista un
segundo consumidor (ABI Desktop). Evitamos paquetes vacíos.

### Flujo de una ejecución (Fase 1)

```text
Web ──POST /api/v1/conversations/:id/messages──▶ API
API: authz(workspace, rol) → límites → INSERT message(user) + run(queued) [1 tx] → enqueue(runId)
Worker: UPDATE run SET running WHERE status='queued' (claim atómico) → context builder
      → provider.stream() → run_events (persistidos, seq) → PUBLISH redis run:{id}
      → message(assistant) + usage_event + run(succeeded|failed|cancelled|timed_out)
Web ──GET /api/v1/runs/:id/events (SSE)──▶ API: replay desde Postgres (seq > Last-Event-ID) + vivo vía Redis
```

Postgres es la fuente de verdad del estado; Redis solo transporta la cola y la notificación en vivo.
Si Redis pierde un job, el worker re-encola runs `queued` al arrancar (jobId = runId, idempotente).

### Puertos de desarrollo (evitan choques con otros proyectos de la máquina)

Postgres `127.0.0.1:45432`, Redis `127.0.0.1:46379`, API `127.0.0.1:4310`, Web `127.0.0.1:4300`.

## Alternativas descartadas

- **Turborepo**: innecesario con este tamaño; se reevalúa si el build supera ~1 min.
- **Prisma**: runtime y motor adicionales; Drizzle es suficiente y más transparente.
- **Supabase**: añadiría su auth y RLS en paralelo; el VPS ya será self-hosted y se pidió no mezclar auth.
- **Temporal**: sobredimensionado para Fase 1; se reevalúa en Fase 3–4 (DAG durable).
- **WebSockets**: SSE cubre streaming servidor→cliente con reconexión estándar (`Last-Event-ID`).
- **Ejecutar runs dentro de la API**: más simple, pero acopla latencia de proveedores al proceso HTTP y
  complica reinicios; el worker separado ya es la arquitectura objetivo.

## Consecuencias

- Dos procesos Node (api, worker) + web en producción; límites de memoria definidos en compose.
- Los paquetes internos no se publican; se consumen vía `workspace:*`.
- Toda entidad de negocio lleva `workspace_id` y FKs compuestas `(workspace_id, id)` (ver ADR-0003).
