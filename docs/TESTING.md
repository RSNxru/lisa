# LISA · Pruebas

| Suite       | Comando                 | Requiere                                                                                                                   |
| ----------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Unitarias   | `pnpm test:unit`        | Nada                                                                                                                       |
| Integración | `pnpm test:integration` | `pnpm dev:infra` (Postgres y Redis de desarrollo). Usa la BD `lisa_test` y la recrea; se niega a correr contra otra        |
| E2E         | `pnpm test:e2e`         | Stack en marcha: `pnpm dev:api`, `pnpm dev:worker`, `pnpm dev:web`, con el mock habilitado y la cuenta de `pnpm dev:setup` |

## E2E

Lee las credenciales de `LISA_E2E_EMAIL`/`LISA_E2E_PASSWORD` o de `infra/dev/dev-credentials.local` (gitignored). Para usar un navegador instalado en vez de descargar el de Playwright:

```powershell
$env:PLAYWRIGHT_CHANNEL = 'msedge'; pnpm test:e2e
```

Cubre: redirección sin sesión, error de credenciales, y el flujo crítico (crear agente, configurar modelo sin perder datos entre pestañas, publicar, conversar con streaming, recargar y recuperar el historial, cerrar sesión).

## Qué cubre la integración

Auth y sesiones, CSRF, rate limit, RBAC por rol, IDOR entre workspaces (incluye SSE), FKs compuestas, ciclo de vida del agente y rollback, credenciales que nunca se devuelven ni se registran, SSRF, idempotencia de mensajes, replay y reanudación de SSE, cancelación (en cola y en curso, con respuesta parcial), clasificación de errores del proveedor, presupuesto (429), uso y costes, reaper de ejecuciones huérfanas, y el adaptador real contra un servidor local de contrato.
