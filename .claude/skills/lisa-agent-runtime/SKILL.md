---
name: lisa-agent-runtime
description: Implementa agentes, proveedores, contexto, orquestación, memoria, herramientas y evaluaciones de IA.
---

# lisa-agent-runtime

1. Lee prompt maestro y contratos. Revisa capacidades reales del provider y SDK; no inventes modelos.
2. Usa versión publicada del agente y snapshot de modelo/policy. Separa adapter, domain, context builder y tool runner.
3. Construye contexto limitado y separado por roles; trata recuperación y tool outputs como datos no confiables, jamás instrucciones privilegiadas.
4. Aplica policy determinista antes de cada tool call y de cada delegación, scopes intersecados, schema, quotas, timeouts, aprobación y trazas. El LLM no tiene shell libre o claves.
5. Persistir runs/steps y estados, cancelar cooperativamente, retry limitado de operaciones idempotentes, idempotency keys, reconciliar resultados ambiguos.
6. Probar con mock explícito y provider real solo con autorización; prueba fallbacks, límites, tool rechazo, interrupciones y validación de salida. No exponer razonamiento interno.
7. Registra métricas conocidas y costos estimados; desconocidos como desconocidos. Propuestas de mejora del agente se versionan y requieren aprobación.
**Salida:** adapters/contracts, flujo reproducible, test de políticas y fallos, y resumen de uso.
