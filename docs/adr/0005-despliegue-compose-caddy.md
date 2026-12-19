# ADR-0005 · Despliegue en VPS con Docker Compose y Caddy

Estado: aceptado (2026-12-19). Verificado en local; sin despliegue real.

## Contexto

LISA corre en un VPS compartido sin GPU. Se necesita un despliegue reproducible, con superficie pública mínima y sin depender de servicios gestionados.

## Decisión

- Un `Dockerfile` multi-target (`api`, `worker`, `web`) sobre `node:24-bookworm-slim` (glibc, por los binarios nativos de Argon2). Las imágenes corren como `node` (uid 1000), sin herramientas de build.
- `api` y `worker` se empaquetan con tsup (los paquetes `@lisa/*` y sus dependencias CJS van dentro del bundle, con un `require` real vía `createRequire`). Las dependencias npm de producción se aíslan con `pnpm deploy --prod`.
- `web` usa la salida standalone de Next.js.
- `infra/compose.prod.yml`: Postgres y Redis solo en una red `internal` sin salida; `api` y `worker` además en `egress` (llaman a proveedores LLM); solo Caddy publica 80/443. Contenedores `read_only`, `no-new-privileges` y con límites de memoria.
- Un servicio `migrate` de una sola ejecución aplica migraciones antes de `api` y `worker`.
- Caddy termina TLS, envía `/api/*` directo a la API (SSE con `flush_interval -1`) y bloquea `/api/v1/ready` y OpenAPI dentro de un `route` ordenado.

## Consecuencias

- El límite de login por IP funciona en producción: Caddy reemplaza `X-Forwarded-For` y la API confía solo porque no es accesible desde fuera.
- Escalar horizontalmente api/worker es posible (estado en Postgres/Redis), pero no está probado.
- Pendiente: imágenes fijadas por digest, escaneo de vulnerabilidades en CI, backups cifrados externos y simulacro de restauración (Fase 6).
