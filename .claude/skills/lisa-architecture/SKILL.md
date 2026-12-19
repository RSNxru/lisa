---
name: lisa-architecture
description: Planifica o revisa arquitectura, límites de dominio, dependencias, contratos y fases de LISA.
---

# lisa-architecture

1. Lee el prompt maestro, CLAUDE.md, ADRs, estado y código relevante. Identifica qué ya existe.
2. Produce un mapa de responsabilidades y flujo de datos. Conserva LISA como motor de agentes, y usa interfaces para NXRU externos.
3. Escoge la solución mínima durable para el incremento; no introducir microservicios o infra innecesaria. Valida compatibilidad de SDK y stack.
4. Define contratos, fallos, persistencia, migración y observabilidad antes de implementar.
5. Registra decisiones y alternativas en ADR; criterios de aceptación y pruebas negativas. No borres trabajo previo.
6. Implementa vertical slice; revisa dependencias y errores. Actualiza ROADMAP/STATUS con pruebas verificadas.
**Salida:** diagrama textual, ADR, contratos, archivos modificados, evidencia y riesgos abiertos.
