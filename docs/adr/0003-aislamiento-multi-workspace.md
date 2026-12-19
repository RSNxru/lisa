# ADR-0003 — Aislamiento por workspace y autorización

- Estado: Aceptada (Fase 1)
- Fecha: 2026-12-19
- Skills aplicadas: lisa-data, lisa-security

## Decisión

1. **Toda tabla de negocio tiene `workspace_id NOT NULL`** y una restricción `UNIQUE (workspace_id, id)`.
   Las FKs entre entidades de negocio son **compuestas** `(workspace_id, x_id) → (workspace_id, id)`:
   la base de datos rechaza, por construcción, un mensaje de un workspace apuntando a una conversación
   de otro.
2. **Autorización server-side centralizada**: un hook de Fastify resuelve `user`, `workspace` activo y
   `role` (desde `memberships`, nunca del cliente). Cada ruta declara un permiso (`agents:write`, …) y se
   evalúa con `can(role, permission)` de `@lisa/domain` (deny-by-default: permiso no listado = denegado).
3. **Repositorios con `workspaceId` obligatorio** en la firma: no existe una función "getAgentById(id)".
   Un recurso de otro workspace responde **404** (no 403) para no revelar existencia.
4. Roles iniciales: `admin`, `editor`, `viewer`. Matriz en `packages/domain/src/permissions.ts`.
5. **RLS de PostgreSQL: diferido** (Fase 2). Se documenta como segunda defensa planificada: rol de
   aplicación sin `BYPASSRLS`, `SET LOCAL app.workspace_id` por transacción y políticas deny-by-default.
   Mientras tanto la defensa es: FKs compuestas + repositorios + pruebas negativas de IDOR en cada ruta.

## Motivo del diferimiento de RLS

Introducir RLS exige transacción por request y un rol de worker separado; hacerlo bien requiere pruebas
propias. Con FKs compuestas y pruebas negativas la Fase 1 queda protegida, y RLS se añade antes de abrir
Knowledge/Memory compartidas (Fase 2), donde el riesgo de fuga crece.

## Pruebas obligatorias

Usuario de workspace A contra agentes, conversaciones, runs, eventos SSE y proveedores de B (404);
viewer contra escritura (403); sin sesión (401); Origin ajeno en mutaciones (403).
