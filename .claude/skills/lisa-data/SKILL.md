---
name: lisa-data
description: Diseña esquemas, migraciones, memoria, almacenamiento de documentos y RAG con aislamiento verificable.
---

# lisa-data

1. Lee modelo lógico, migration history, contratos y políticas. Inspecciona constraints, relaciones y queries; no modificar tablas live sin aprobación.
2. Modela workspace, author/owner, versionado, constraints anti-cross-tenant, índices, timestamps UTC, políticas de borrado y retención.
3. Migraciones incrementales y verificables con base nueva y upgrade. No reset/destrucción de datos; rollback/forward-fix documentado.
4. RAG: validar MIME/tamaño, extracción aislada, chunks con referencia, embeddings con modelo y dimensión explícita, ACL previa a retrieval, citas y eliminación asociada.
5. Memoria: origen, alcance, expiración, edición, consentimiento, sin secretos; recuperar solo lo pertinente y autorizado.
6. RLS deny-by-default si aplica; autorización centralizada y pruebas negativas sin usar service role de usuario. Worker mínimo privilegio.
7. Probar consultas, fallos de ingestión, borrar archivo/chunks, aislamiento, backfill y reindex. Verificar métricas en lugar de inventar rendimiento.
**Salida:** esquema y migration, tests de upgrade/aislamiento, instrucciones y limitaciones.
