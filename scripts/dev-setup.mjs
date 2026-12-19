#!/usr/bin/env node
/**
 * Preparación del entorno de DESARROLLO local (idempotente):
 *  1. Crea .env desde .env.example con una LISA_MASTER_KEY aleatoria (si .env no existe).
 *  2. Aplica migraciones.
 *  3. Crea un admin de desarrollo con contraseña aleatoria y el proveedor MOCK.
 *     Las credenciales se guardan en infra/dev/dev-credentials.local (gitignored).
 * Se niega a ejecutarse con NODE_ENV=production.
 */
import { execSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(root, '.env');
const credPath = path.join(root, 'infra/dev/dev-credentials.local');

if (process.env.NODE_ENV === 'production') {
  console.error('dev-setup no se ejecuta en producción.');
  process.exit(1);
}

if (!existsSync(envPath)) {
  const example = readFileSync(path.join(root, '.env.example'), 'utf8');
  const key = randomBytes(32).toString('base64');
  writeFileSync(envPath, example.replace(/^LISA_MASTER_KEY=.*$/m, `LISA_MASTER_KEY=${key}`), {
    mode: 0o600,
  });
  console.log('✓ .env creado con una clave maestra nueva (no la compartas).');
} else {
  console.log('• .env ya existe; no se modifica.');
}

const env = { ...process.env };
for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
  if (m && env[m[1]] === undefined) env[m[1]] = m[2];
}

// Argumentos constantes (sin entrada de usuario); execSync usa la shell del sistema para resolver pnpm.
const run = (args, extraEnv = {}) =>
  execSync(['pnpm', ...args].join(' '), {
    cwd: root,
    stdio: 'inherit',
    env: { ...env, ...extraEnv },
  });

run(['--filter', '@lisa/db', 'migrate']);

let creds;
if (existsSync(credPath)) {
  creds = JSON.parse(readFileSync(credPath, 'utf8'));
  console.log(`• Credenciales de desarrollo existentes en ${path.relative(root, credPath)}`);
} else {
  creds = { email: 'admin@lisa.test', password: randomBytes(18).toString('base64url') };
  writeFileSync(credPath, JSON.stringify(creds, null, 2) + '\n', { mode: 0o600 });
  console.log(`✓ Credenciales de desarrollo guardadas en ${path.relative(root, credPath)}`);
}

run(['--filter', '@lisa/api', 'bootstrap:admin', '--', '--with-mock-provider'], {
  LISA_BOOTSTRAP_EMAIL: creds.email,
  LISA_BOOTSTRAP_PASSWORD: creds.password,
  LISA_BOOTSTRAP_NAME: 'Admin desarrollo',
});
console.log(
  '✓ Entorno de desarrollo listo. Arranca: pnpm dev:api · pnpm dev:worker · pnpm dev:web',
);
