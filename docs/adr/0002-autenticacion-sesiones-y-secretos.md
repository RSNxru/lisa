# ADR-0002 — Autenticación, sesiones, CSRF y secretos

- Estado: Aceptada (Fase 1). Revisar antes de exposición pública (Fase 6: MFA).
- Fecha: 2026-12-19
- Skills aplicadas: lisa-security

## Contexto

LISA es privada: registro público deshabilitado, bootstrap de admin controlado, compatibilidad futura con
IDENTITY vía OIDC. El prompt pide no implementar primitivas criptográficas propias.

## Decisión

### Contraseñas

- **Argon2id** mediante `@node-rs/argon2` (binarios precompilados, parámetros OWASP: m=19 MiB, t=2, p=1).
- Mínimo 12 caracteres, máximo 256. Comparación y hash a cargo de la biblioteca.
- Mensaje de error de login idéntico para usuario inexistente / clave incorrecta; se ejecuta un hash
  de relleno cuando el usuario no existe para no filtrar existencia por tiempo.

### Sesiones (patrón de sesiones de servidor, sin JWT)

- Token = 32 bytes de `crypto.randomBytes`, codificado base64url. En DB solo se guarda `SHA-256(token)`.
- Cookie `lisa_session`: `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` en producción (`__Host-` prefix en prod).
- Expiración absoluta 7 días, expiración por inactividad 12 h (renovación deslizante como máximo cada 15 min).
- Revocación: logout borra la sesión; desactivar usuario invalida todas sus sesiones.
- El rol **no se guarda en la sesión**: se lee de `memberships` en cada request → revocar un rol es inmediato.

### CSRF

- Toda petición mutante (POST/PATCH/PUT/DELETE) autenticada con cookie exige:
  1. Cabecera `Origin` (o `Referer`) perteneciente a `LISA_ALLOWED_ORIGINS`, y
  2. `Content-Type: application/json` (bloquea formularios HTML simples).
- `SameSite=Lax` como segunda capa. API keys (Fase 5) no usan cookies y no aplican esta regla.

### Rate limiting

- Login: 5 intentos/minuto por IP+email y 20/minuto por IP (Redis como store compartido).
- Resto de API: límite global configurable por IP.

### Secretos de proveedores

- **AES-256-GCM** de `node:crypto` (AEAD estándar). IV aleatorio de 12 bytes por cifrado.
- AAD = `workspace_id:credential_id:key_version` → un ciphertext no puede moverse a otra fila/workspace.
- Clave maestra `LISA_MASTER_KEY` (32 bytes base64) **fuera de la DB**, con identificador `LISA_MASTER_KEY_ID`.
  Formato almacenado: `v1.<keyId>.<iv>.<tag>.<ciphertext>` → permite rotación (re-cifrar por lotes).
- La API **nunca devuelve** un secreto: solo `configured`, `updatedAt`, `keyId`. Para cambiarlo se reemplaza.
- Los secretos se descifran solo en el worker / al probar conexión, nunca llegan al LLM ni al frontend.

### Registro y bootstrap

- Sin endpoint de registro. El primer admin se crea con `pnpm --filter @lisa/api bootstrap:admin`,
  que lee email/clave por variables de entorno o stdin; nunca de argumentos visibles en `ps`.

## Alternativas consideradas

- **Better Auth / Auth.js**: maduras, pero imponen su esquema de usuarios/organizaciones en paralelo al
  modelo de workspaces y su integración Fastify+Next en proxy añade superficie. El patrón de sesiones de
  servidor con Argon2id + token aleatorio hasheado es estándar (OWASP Session Management) y solo usa
  primitivas de bibliotecas mantenidas.
- **JWT stateless**: revocación difícil; descartado para sesiones de panel.

## Consecuencias / pendientes

- MFA (TOTP/WebAuthn) obligatorio antes de exponer el panel a Internet (Fase 6).
- OIDC con IDENTITY: se añadirá `openid-client` y tabla `user_identities`; las sesiones locales se mantienen.
- Rotación de `LISA_MASTER_KEY`: script de re-cifrado pendiente (Fase 6); el formato ya lo soporta.
