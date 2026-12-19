# LISA · Limitaciones conocidas (Fases 0–1)

Estado real al 2026-12-19. Cada punto indica su impacto y qué lo resuelve.

## Funcionales

- **Proveedor real sin verificar contra un servicio real.** El adaptador `openai_compatible` pasó pruebas de contrato contra un servidor HTTP local que imita la API (streaming, uso, errores 401/429/5xx, cancelación). No se usó ninguna credencial real ni se generó coste. Para declararlo verificado: configura un proveedor (por ejemplo Ollama en tu red con `LISA_ALLOW_PRIVATE_PROVIDER_HOSTS=true`, o una clave cargada por ti en Model Hub) y ejecuta una conversación.
- **Sin gestión de usuarios en la UI ni en la API.** Solo existe `bootstrap:admin` para el primer administrador. Altas, roles, cambio y recuperación de contraseña quedan para la siguiente iteración.
- **Sin creación de workspaces desde la UI.** El selector aparece solo si el usuario pertenece a más de uno.
- **Respuestas en texto plano.** No se renderiza Markdown (evita XSS); los bloques de código se ven como texto.
- **Tokens estimados** (aprox. 4 caracteres por token) cuando el proveedor no informa uso; se etiquetan como "estimado".
- Conocimiento (Fase 2), herramientas (Fase 3), equipos (Fase 4), voz, avatar y Prompt Lab (Fase 5) no existen: se muestran como fases futuras, nunca como controles activos.

## Seguridad

- **RLS de Postgres diferido** (ADR-0003). El aislamiento se aplica en la capa de aplicación (workspace en cada consulta), con FKs compuestas `(workspace_id, id)` y pruebas negativas. RLS se suma como defensa en profundidad antes de Fase 3.
- **Sin MFA** ni bloqueo progresivo de cuentas (hay rate limit por IP y por IP+correo). Fase 6.
- **Sin API keys de cliente** (Fase 5).
- En desarrollo, las peticiones que pasan por el proxy de Next llegan a la API como 127.0.0.1, así que el límite por IP es compartido. En producción Caddy envía `/api/*` directo a la API con `X-Forwarded-For` propio.
- `LISA_TRUST_PROXY=true` confía en cualquier proxy: es seguro solo porque la API no publica puertos y vive en una red interna detrás de Caddy.

## Operación

- **CI escrita pero no ejecutada** (no hay remoto). Las imágenes base no están fijadas por digest.
- **Backups y restauración sin implementar ni probar.** `docs/DEPLOY.md` documenta el procedimiento previsto; la Fase 6 exige un simulacro de restauración real.
- Sin métricas, alertas ni trazas distribuidas; hay logs JSON con redacción y `requestId`.
- E2E locales usan Edge (`PLAYWRIGHT_CHANNEL=msedge`) porque el Chromium de Playwright 1.66 no está descargado en esta máquina.
- `apps/web/AGENTS.md` lo genera `next dev` automáticamente; no es documentación del proyecto.
