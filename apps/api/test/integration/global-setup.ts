import postgres from 'postgres';
import { runMigrations } from '@lisa/db';
import { TEST_DATABASE_URL } from './test-env';

/**
 * Prepara la base AISLADA de tests (lisa_test). Se niega a operar sobre una base
 * cuyo nombre no termine en "_test": jamás toca desarrollo ni producción.
 */
export default async function setup() {
  const dbName = new URL(TEST_DATABASE_URL).pathname.slice(1);
  if (!dbName.endsWith('_test')) {
    throw new Error(`Base de tests inválida "${dbName}": debe terminar en _test.`);
  }
  const sql = postgres(TEST_DATABASE_URL, { max: 1, onnotice: () => {} });
  try {
    await sql`drop schema if exists public cascade`;
    await sql`drop schema if exists drizzle cascade`;
    await sql`create schema public`;
    await sql`create extension if not exists vector`;
  } finally {
    await sql.end();
  }
  // Valida además que las migraciones aplican sobre una base vacía.
  await runMigrations(TEST_DATABASE_URL);
}
