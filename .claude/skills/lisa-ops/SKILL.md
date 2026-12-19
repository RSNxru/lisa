---
name: lisa-ops
description: Desarrolla y revisa Docker, CI/CD, despliegue, observabilidad, recursos y respaldos de LISA.
---

# lisa-ops

1. Revisa entorno y objetivos: VPS compartido sin GPU, Docker Compose primero, separación dev/test/prod. No asumir recursos disponibles.
2. Contenedores non-root, health/readiness, límites configurables, volumen persistente, red privada, solo proxy público, TLS y configuración validada.
3. DB/Redis no públicos, sin Docker socket en app, secrets fuera de imagen y logs. Dependencias pinneadas y CI con mínimos permisos.
4. Define métricas/structured logs redacted, trace IDs, worker heartbeat, alertas y presupuesto de CPU/RAM/disco. Medir antes de ampliar.
5. Backup cifrado fuera del VPS y restauración probada, RPO/RTO medidos, procedimiento rollback y runbook. Integración con ARKFLOW/SENTINEL como contratos.
6. Prueba compose local, build y reinicios controlados; despliegue externo, gastos y cambios de producción requieren autorización explícita.
**Salida:** configuración reproducible, evidencia de health, restore/rollback cuando probados y checklist de producción.
