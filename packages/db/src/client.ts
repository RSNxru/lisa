import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

export type Database = ReturnType<typeof createDb>['db'];
export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
/** Base o transacción: los repositorios aceptan ambos. */
export type DbOrTx = Database | Tx;

export function createDb(url: string, opts: { max?: number; appName?: string } = {}) {
  const client = postgres(url, {
    max: opts.max ?? 10,
    idle_timeout: 30,
    connect_timeout: 10,
    connection: { application_name: opts.appName ?? 'lisa' },
    // Los timestamps se manejan como Date en UTC.
    onnotice: () => {},
  });
  const db = drizzle(client, { schema });
  return { db, client, close: () => client.end({ timeout: 5 }) };
}
