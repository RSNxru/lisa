# LISA · Estado actual

Última actualización: 2026-12-19. Alcance: **Fase 0 y Fase 1** (vertical slice real).

Este documento solo registra lo que se ejecutó y se comprobó. Lo que no tiene evidencia figura como pendiente o limitado.

## Qué funciona hoy

| Área                                                                                                                                | Estado                                               | Evidencia                                                                                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Monorepo pnpm, TypeScript strict, ESLint, Prettier                                                                                  | Verificado                                           | `pnpm lint`, `pnpm format:check`, `pnpm typecheck` en verde                                                                                                                                  |
| Infra de desarrollo (Postgres 17 + pgvector, Redis 7.4)                                                                             | Verificado                                           | `infra/compose.dev.yml`, solo en 127.0.0.1 (45432 / 46379)                                                                                                                                   |
| Migraciones forward-only, idempotentes                                                                                              | Verificado                                           | BD vacía y segunda ejecución sin cambios; contenedor `migrate` en el stack de producción                                                                                                     |
| Auth privada (Argon2id, sesión opaca HttpOnly, expiración idle/absoluta)                                                            | Verificado                                           | Integración + E2E; cookie `__Host-lisa_session` Secure/SameSite=Lax a través de Caddy                                                                                                        |
| CSRF (Origin + JSON), rate limit de login por IP y por IP+correo                                                                    | Verificado                                           | Integración                                                                                                                                                                                  |
| RBAC admin/editor/viewer, deny-by-default                                                                                           | Verificado                                           | Integración (rutas por rol)                                                                                                                                                                  |
| Aislamiento entre workspaces (agentes, conversaciones, runs, SSE, proveedores)                                                      | Verificado                                           | Pruebas negativas de integración (IDOR → 404) y FKs compuestas que rechazan referencias cruzadas                                                                                             |
| Agent Studio: borrador, revisión optimista, publicación inmutable, rollback, archivo, duplicado                                     | Verificado                                           | Integración + E2E en navegador                                                                                                                                                               |
| Plantillas ABI, LIA, ISA, SOI, NIS (sin permisos ni herramientas)                                                                   | Verificado                                           | Integración; creación por UI                                                                                                                                                                 |
| Model Hub: proveedores, credencial cifrada AES-256-GCM (solo reemplazar), prueba de conexión, catálogo declarado/detectado, tarifas | Verificado                                           | Integración; UI revisada                                                                                                                                                                     |
| Guard SSRF (metadata, link-local, privadas salvo opt-in; DNS rebinding)                                                             | Verificado                                           | Unit + integración                                                                                                                                                                           |
| Proveedor mock explícito (`[MOCK]`, etiqueta Simulado)                                                                              | Verificado                                           | Unit, integración, E2E                                                                                                                                                                       |
| Adaptador real `openai_compatible` (HTTP + SSE, sin SDK)                                                                            | **Contrato verificado, servicio real no verificado** | Probado solo contra un servidor local que imita la API. Ver Limitaciones                                                                                                                     |
| Runtime: contexto determinista, presupuesto de contexto, streaming SSE, cancelación, timeout, heartbeat, reaper                     | Verificado                                           | Integración (replay/resume, cancelación parcial, worker_lost) + UI (cancelación y recarga a mitad de ejecución)                                                                              |
| Presupuesto diario por workspace (ejecuciones y tokens)                                                                             | Verificado                                           | Integración (429 `budget_exceeded`)                                                                                                                                                          |
| Uso, latencias y costes (null = sin tarifa, nunca 0)                                                                                | Verificado                                           | Integración; Control Center con datos reales                                                                                                                                                 |
| Auditoría sin secretos ni contenido de mensajes                                                                                     | Verificado                                           | Integración (la clave nunca aparece en respuestas ni logs)                                                                                                                                   |
| Panel web (login, Control Center, Agent Studio, Conversaciones, Model Hub, Ejecuciones, Auditoría)                                  | Verificado                                           | Revisión en navegador a 1024, 1440 y 375 px; build de producción; E2E                                                                                                                        |
| Imágenes Docker non-root (api, worker, web)                                                                                         | Verificado                                           | Build local; `id -u` = 1000                                                                                                                                                                  |
| Stack de producción (Compose + Caddy)                                                                                               | Verificado en local                                  | Smoke test con TLS local de Caddy: health, `/ready` y OpenAPI bloqueados (404), login, publicación, SSE (13 eventos, `succeeded`), historial, logout, reinicio completo sin pérdida de datos |
| CI (GitHub Actions)                                                                                                                 | **Escrito, no ejecutado**                            | No hay remoto configurado                                                                                                                                                                    |
| Despliegue en el VPS                                                                                                                | **No realizado**                                     | Requiere autorización explícita                                                                                                                                                              |

## Resultados de la última verificación (2026-12-19)

```
pnpm lint               → sin errores
pnpm format:check       → todos los archivos con formato
pnpm typecheck          → 10 paquetes OK
pnpm test:unit          → 6 archivos, 50 tests OK
pnpm test:integration   → 2 archivos, 35 tests OK (Postgres + Redis reales)
pnpm build              → api, worker y web OK
E2E (Playwright, Edge)  → 3 tests OK (flujo crítico completo)
docker build api/worker/web → OK; smoke del stack de producción OK
```

## Defectos encontrados y corregidos durante la verificación

- El rate limit de login se aplicaba antes de parsear el cuerpo y degradaba a solo-IP (se movió a `preHandler`).
- En la imagen, el CLI de migraciones buscaba `dist/migrations` (ahora `LISA_MIGRATIONS_DIR` explícito y ruta corregida).
- El bundle ESM fallaba con `Dynamic require of "assert"` al arrancar (banner `createRequire` en tsup). Solo aparecía en producción: el modo dev usa tsx.
- `bootstrap:admin` salía con código 0 sin crear nada si la contraseña llegaba por tubería sin salto de línea.
- Caddy exponía `/api/v1/ready` porque evalúa `handle_path` antes que `respond` (ahora `route` ordenado).

## Limitaciones conocidas

Ver [LIMITATIONS.md](LIMITATIONS.md).

## Siguiente prioridad

1. Gestión de usuarios y miembros (alta/baja/rol por admin, cambio de contraseña); hoy solo existe el bootstrap del primer admin.
2. Verificar el adaptador real contra un proveedor autorizado por ti (Ollama local o una clave configurada localmente).
3. Primer push a un remoto privado para ejecutar la CI.
4. Fase 2: memoria y RAG.
