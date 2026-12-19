---
name: lisa-security
description: Revisa o implementa autenticación, aislamiento, permisos, secretos, flujos de tools y seguridad de LISA.
---

# lisa-security

1. Modela activos, actores, límites de confianza y superficies. Identifica daño en caso de IDOR, injection, SSRF, robo de key y gasto abusivo.
2. Verifica auth y ACL server-side en API, recursos, SSE, descargas, búsqueda y worker. Deny-by-default; tenant/role efectivos no provienen del cliente ni del LLM.
3. Secrets cifrados con bibliotecas estándar y clave fuera de DB; hashes de API keys, rotación, redaction, nunca secrets en Git/logs/prompts/UI.
4. Tools tipadas con scopes, destinos permitidos y aprobación exacta. No ejecución arbitraria, socket Docker o permisos globales. Prevenir SSRF, redirect y replay; límites de tamaño/tiempo/costo.
5. CORS/CSRF/cookies/headers según arquitectura y MFA antes de exposición pública. Minimiza PII y retención.
6. Tests negativos obligatorios: cross-tenant, viewer/admin, API key, stream, tool injection, SSRF, approval/replay, redaction. Escanea dependencias y secretos según tooling disponible.
7. Prioriza severidades; no declarar segura la aplicación solo por pasar tests. No usar secretos reales ni probar contra producción sin autorización.
**Salida:** threat model actualizado, hallazgos y severidad, fixes, evidencia negativa y riesgo restante.
