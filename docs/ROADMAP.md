# LISA · Roadmap

Estados: **Verified** (con evidencia), **In progress**, **Planned**, **Blocked**. Nada se marca Verified sin una prueba ejecutada; el detalle está en [STATUS.md](STATUS.md).

## Fase 0 — Discovery y fundamento

| Entregable                                                          | Estado                                          |
| ------------------------------------------------------------------- | ----------------------------------------------- |
| Monorepo, TypeScript strict, lint, formato, typecheck, tests, build | Verified                                        |
| ADRs 0001–0005, modelo de amenazas ([SECURITY.md](SECURITY.md))     | Verified                                        |
| Compose de desarrollo aislado y `.env.example` sin secretos         | Verified                                        |
| Health y readiness                                                  | Verified                                        |
| Pipeline CI                                                         | In progress: escrita, no ejecutada (sin remoto) |

## Fase 1 — Vertical slice real

| Entregable                                                     | Estado                                                                          |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Auth privada, workspace, RBAC mínimo, migraciones              | Verified                                                                        |
| Shell web y branding                                           | Verified                                                                        |
| Agent Studio: CRUD, borrador, publicación, versiones, rollback | Verified                                                                        |
| Provider Hub con mock explícito                                | Verified                                                                        |
| Adaptador real `openai_compatible`                             | In progress: contrato verificado; falta prueba con un proveedor real autorizado |
| Conversaciones, runtime, streaming SSE, historial, cancelación | Verified                                                                        |
| Presupuesto diario y logging con redacción                     | Verified                                                                        |
| Aislamiento negativo entre workspaces                          | Verified                                                                        |
| Imágenes y stack de producción (Compose + Caddy)               | Verified en local; despliegue en VPS **Blocked** a la espera de tu autorización |
| Gestión de usuarios y miembros                                 | Planned (siguiente prioridad)                                                   |

**Criterio de salida de Fase 1:** cumplido salvo la verificación del proveedor real, que requiere tu proveedor o tu clave configurada localmente.

## Fase 2 — Memoria y RAG

Planned: memoria CRUD con políticas, ingesta TXT/MD/PDF en worker, embeddings (pgvector), búsqueda híbrida, citas, ACL por colección y borrado que revoca el acceso a sus chunks.

## Fase 3 — Herramientas y ejecuciones durables

Planned: Tool Registry tipado, scopes, aprobaciones humanas, outbox, reintentos idempotentes, contratos de lectura con SENTINEL y ARKFLOW. Antes: RLS de Postgres.

## Fase 4 — Multiagente y modelos

Planned: equipos/DAG con límites de fanout y profundidad, fallbacks con consentimiento, catálogo ampliado, trazas y costes.

## Fase 5 — Lab, voz y clientes

Planned: Prompt Lab, datasets y evaluaciones, voz STT/TTS, eventos de avatar, API keys con scopes, ejemplos para ABI Desktop/Launcher.

## Fase 6 — Producción y resistencia

Planned: MFA, revisión OWASP, backups externos cifrados con simulacro de restauración, métricas y alertas, pruebas de carga, rollback y runbooks.
