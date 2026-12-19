# ADR-0004 — Runtime, proveedores y streaming

- Estado: Aceptada (Fase 1)
- Fecha: 2026-12-19
- Skills aplicadas: lisa-agent-runtime, lisa-architecture

## Proveedores

Interfaz propia mínima (`LlmProvider.stream(request, signal)` → `AsyncIterable<ProviderEvent>` +
`listModels()`), sin depender de SDKs de terceros en Fase 1:

- **`openai_compatible` (real)**: `POST {baseUrl}/chat/completions` con `stream: true` y
  `stream_options.include_usage`. Cubre OpenAI, Ollama (`http://host:11434/v1`), vLLM, LM Studio y el
  endpoint compatible de Gemini, **siempre que el destino lo implemente**; no se asume equivalencia de
  capacidades. Se elige primero porque un solo adaptador desbloquea el PC local con Ollama por red privada.
- **`mock` (prueba)**: determinista, sin red, etiquetado `MOCK` en API y UI. Habilitado solo si
  `LISA_ENABLE_MOCK_PROVIDER=true`. Permite verificar el flujo completo sin secretos.
- Anthropic / Gemini nativos: Fase 4, con SDK oficial y verificación de documentación vigente.

Estado de verificación: el adaptador real se prueba contra un servidor HTTP local que implementa el
protocolo SSE de chat completions (test de contrato). **No se ha verificado contra un proveedor real**
porque no hay credenciales autorizadas; ver `docs/STATUS.md`.

### Guardia de destino (SSRF)

`baseUrl` solo `http(s)`, sin credenciales en la URL; resolución DNS y bloqueo de link-local,
metadatos cloud (169.254.0.0/16, fd00:ec2::254), `0.0.0.0/8` y multicast. Loopback y redes privadas solo si
`LISA_ALLOW_PRIVATE_PROVIDER_HOSTS=true` (necesario para Ollama en LAN/Tailscale). Redirecciones desactivadas.

### Resiliencia

Timeout total por run, `AbortSignal` cooperativo (cancelación), clasificación de errores
(`timeout`, `rate_limited`, `auth`, `bad_request`, `upstream`, `network`). **Sin reintentos automáticos de una
generación ya iniciada** (no es idempotente respecto al coste); reintento con jitter solo para
`listModels`/prueba de conexión. Fallback entre proveedores: no existe en Fase 1 (opt-in en Fase 4).

## Context builder

Determinista y puro (`packages/runtime`): `system` = política de plataforma + identidad/propósito +
traducción determinista de personalidad + instrucciones del agente (versión **publicada**). Luego
historial reciente en orden cronológico hasta `contextBudgetTokens` (estimación ~4 caracteres/token,
declarada como estimación). Los mensajes de usuario y futuras fuentes (RAG/tool output) van en roles de
datos, nunca concatenados al system prompt.

## Runs y eventos

- Estados: `queued → running → succeeded | failed | cancelled | timed_out`. Transiciones validadas en
  `@lisa/domain` y aplicadas con `UPDATE … WHERE status = <esperado>` (claim atómico, sin doble ejecución).
- Cada run guarda `agent_version_id`, `provider_id`, `model` y un snapshot de config → reproducibilidad.
- `run_events (run_id, seq)` persistidos; deltas de texto agrupados cada ~100 ms para no saturar Postgres.
- Notificación en vivo por Redis Pub/Sub `lisa:run:{id}`; el SSE hace replay desde Postgres con
  `Last-Event-ID`, de modo que una reconexión no duplica ni pierde eventos.
- Cancelación: `POST /runs/:id/cancel` marca `cancel_requested_at` y publica en `lisa:run-cancel`; el worker
  aborta el stream y guarda el texto parcial como mensaje `partial`.
- Heartbeat del worker cada 5 s; un reaper marca `failed (worker_lost)` los runs `running` sin heartbeat
  > 60 s. Runs `queued` huérfanos se re-encolan al arrancar.
- Idempotencia de envío: `clientMessageId` único por conversación; repetir el POST devuelve el mismo run.

## Uso y costes

`usage_events` registra tokens (fuente `provider` o `estimated`), latencia y coste estimado **solo si el
modelo tiene tarifa declarada** (con fecha y fuente). Sin tarifa → coste `null` (mostrado como
"desconocido"). Límites diarios por workspace (runs y tokens) verificados antes de encolar.
