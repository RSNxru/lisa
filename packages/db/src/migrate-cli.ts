import { runMigrations } from './migrate';

const url = process.env.LISA_DATABASE_URL;
if (!url) {
  console.error('LISA_DATABASE_URL no está definida.');
  process.exit(1);
}
const started = Date.now();
await runMigrations(url);
console.log(`Migraciones aplicadas en ${Date.now() - started} ms.`);
