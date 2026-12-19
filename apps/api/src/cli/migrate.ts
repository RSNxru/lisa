import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runMigrations } from '@lisa/db';

/**
 * Aplica las migraciones pendientes (forward-only, idempotente). En la imagen de
 * producción las migraciones SQL viven en /app/migrations (dist/cli/../../migrations);
 * LISA_MIGRATIONS_DIR permite fijarlo explícitamente.
 * Uso: node dist/cli/migrate.js   (paso único antes de arrancar api/worker)
 */
const url = process.env.LISA_DATABASE_URL;
if (!url) {
  console.error('LISA_DATABASE_URL no está definida.');
  process.exit(1);
}
const folder =
  process.env.LISA_MIGRATIONS_DIR ??
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../migrations');
const started = Date.now();
try {
  await runMigrations(url, folder);
  console.log(`Migraciones aplicadas en ${Date.now() - started} ms.`);
} catch (err) {
  console.error(
    'Fallo al aplicar migraciones:',
    err instanceof Error ? err.message : 'error desconocido',
  );
  process.exit(1);
}
