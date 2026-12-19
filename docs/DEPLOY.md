# LISA · Despliegue en VPS (runbook)

> Estado: el stack se verificó **en local** con TLS interno de Caddy. Todavía no se desplegó en ningún servidor. Desplegar requiere tu autorización explícita.

## Requisitos

- VPS Linux con Docker Engine y Docker Compose v2.24 o superior. No requiere GPU.
- Un dominio con registro A/AAAA apuntando al VPS (Caddy obtiene el certificado TLS automáticamente).
- Puertos 80 y 443 abiertos; ningún otro.
- RAM orientativa: unos 230 MB en reposo medidos en local; límites configurados en total de unos 3,1 GB (ajustables en `infra/compose.prod.yml`).

## Primera instalación

```bash
git clone <repo-privado> lisa && cd lisa
cp infra/production.env.example infra/production.env
chmod 600 infra/production.env
# Completa los secretos (genera cada uno con):
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Variables obligatorias: `LISA_DOMAIN`, `POSTGRES_PASSWORD` (también dentro de `LISA_DATABASE_URL`), `REDIS_PASSWORD` (también dentro de `LISA_REDIS_URL`), `LISA_MASTER_KEY` y `LISA_ALLOWED_ORIGINS=https://<dominio>`.

```bash
docker compose -f infra/compose.prod.yml --env-file infra/production.env build
docker compose -f infra/compose.prod.yml --env-file infra/production.env up -d
docker compose -f infra/compose.prod.yml --env-file infra/production.env ps
```

El servicio `migrate` aplica las migraciones y termina; `api` y `worker` arrancan solo si terminó bien.

### Primer administrador

La contraseña se lee por stdin (mínimo 12 caracteres) y nunca va como argumento:

```bash
docker compose -f infra/compose.prod.yml --env-file infra/production.env \
  exec -T -e LISA_BOOTSTRAP_EMAIL=tu@dominio api node dist/cli/bootstrap-admin.js
```

Después, en el panel: Model Hub → Agregar proveedor → Configurar clave → Probar conexión → Importar modelos.

## Actualizar

```bash
git pull
docker compose -f infra/compose.prod.yml --env-file infra/production.env build
docker compose -f infra/compose.prod.yml --env-file infra/production.env up -d
```

Las migraciones son forward-only. **Rollback:** etiqueta las imágenes por versión (`LISA_VERSION=x.y.z` en el env) y vuelve a la etiqueta anterior solo si esa versión no exige una migración incompatible. Toma un backup antes de actualizar.

## Backups (procedimiento previsto, aún no probado)

```bash
# Base de datos
docker compose -f infra/compose.prod.yml --env-file infra/production.env \
  exec -T postgres pg_dump -U lisa -Fc lisa > lisa-$(date +%F).dump
# Cifrar antes de sacarlo del VPS (por ejemplo con age o gpg) y guardar fuera del servidor.
```

Guarda `LISA_MASTER_KEY` por separado del dump. La Fase 6 exige un simulacro de restauración medido (RPO/RTO) antes de dar esto por verificado.

## Verificación tras desplegar

- `https://<dominio>/api/v1/health` responde `{"status":"ok"}`.
- `https://<dominio>/api/v1/ready` responde 404 (interno).
- Login, crear y publicar un agente, conversar y recargar.
- `docker compose ... logs api worker` no muestra secretos.

## Problemas comunes

| Síntoma                                             | Causa probable                                                                                         |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `api` no arranca: `ConfigError`                     | Falta una variable o `LISA_ALLOWED_ORIGINS` no es https                                                |
| Login 403 `csrf_rejected`                           | El dominio no coincide con `LISA_ALLOWED_ORIGINS`                                                      |
| La prueba de conexión falla con "Destino rechazado" | El proveedor está en una IP privada: activa `LISA_ALLOW_PRIVATE_PROVIDER_HOSTS=true` solo si es tu red |
| Ejecuciones en "worker_lost"                        | El worker se reinició durante una ejecución; revisa memoria y logs                                     |
