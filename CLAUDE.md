# LISA · NXRU — Reglas permanentes del repositorio

- Producto: infraestructura privada de agentes IA; ABI, LIA, ISA, SOI y NIS son configuraciones, no casos especiales del núcleo.
- Antes de editar: inspecciona repo, instrucciones, capacidades, status Git y tests. Respeta cambios existentes. No clones interfaces ni activos de terceros.
- Visión y alcance: lee `LISA_Prompt_Maestro_Claude.md` cuando se inicia una fase o se decide arquitectura. `docs/LISA_DESIGN.md` es la norma visual. La referencia original es solo inspiración.
- Stack inicial propuesto: TypeScript strict, Next.js, Fastify, PostgreSQL/pgvector, Redis/BullMQ, Docker Compose. Mantén un stack existente compatible y documenta cambios.
- Prioridad: vertical slice real. No inventes datos, métricas, endpoints, SDKs, capturas ni resultados de pruebas. Mock solo en modo claramente etiquetado.
- Autorización server-side y deny-by-default; workspace y scopes en cada operación. El LLM no otorga permisos. Herramientas tipadas, limitadas, aprobadas y auditadas. Sin shell arbitrario ni secretos en prompts/logs/cliente.
- LISA no sustituye SENTINEL, ARKFLOW o AXIOM. Usa adaptadores y contratos.
- Identidad visual: negro, burdeos, marfil, bordes finos, controles rectangulares, focus visible, tipografía ligera. Usa assets en brand/. No naranja ni verde de marca. Accesibilidad y estados de error/empty/loading.
- Revisa y usa las skills relevantes en `.claude/skills/`. No supongas que hay plugins/MCP instalados ni los instales sin autorización.
- Fases pequeñas, lint/typecheck/test/build, pruebas de aislamiento negativas, persistencia y UI real. Revisión visual con navegador cuando exista. Actualiza `docs/STATUS.md`, `docs/ROADMAP.md` y ADRs, con resultados verificados.
- No deploy real, gastos, modificaciones de producción, data deletion, credenciales reales, push/merge a main ni cambios irreversibles sin autorización. No desactives pruebas para entregar.
- Si no puedes completar una parte, deja evidencia del estado real, limitaciones y siguiente paso. No marques como verified sin evidencia.
