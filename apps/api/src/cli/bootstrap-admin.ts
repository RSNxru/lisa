/**
 * Bootstrap controlado del primer administrador (no existe registro público).
 *
 * Variables:
 *   LISA_BOOTSTRAP_EMAIL      (obligatoria)
 *   LISA_BOOTSTRAP_PASSWORD   (si falta se lee de stdin; nunca por argumento de CLI)
 *   LISA_BOOTSTRAP_NAME       (opcional, por defecto "Administrador")
 *   LISA_BOOTSTRAP_WORKSPACE  slug del workspace (por defecto "nxru")
 *   LISA_BOOTSTRAP_WORKSPACE_NAME (por defecto "NXRU")
 * Flags:
 *   --reset-password   permite cambiar la contraseña de un usuario existente
 *   --with-mock-provider crea el proveedor MOCK (solo si LISA_ENABLE_MOCK_PROVIDER=true)
 */
import { createInterface } from 'node:readline/promises';
import { loadEnv } from '@lisa/config';
import { createDb, identityRepo, providersRepo, usageRepo } from '@lisa/db';
import { MOCK_MODELS } from '@lisa/providers';
import { hashPassword, validatePasswordPolicy } from '../lib/passwords';

async function readPassword(): Promise<string> {
  if (process.env.LISA_BOOTSTRAP_PASSWORD) return process.env.LISA_BOOTSTRAP_PASSWORD;
  process.stderr.write('Contraseña del administrador (stdin): ');
  if (!process.stdin.isTTY) {
    // Entrada por tubería: leer hasta EOF (con o sin salto de línea final).
    // Con readline, una entrada sin "\n" nunca resolvía y el proceso salía con 0 en silencio.
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
    process.stderr.write('\n');
    return (Buffer.concat(chunks).toString('utf8').split(/\r?\n/)[0] ?? '').trim();
  }
  const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: false });
  const line = (await rl.question('')).trim();
  rl.close();
  return line;
}

async function main() {
  const env = loadEnv();
  const email = process.env.LISA_BOOTSTRAP_EMAIL?.trim();
  if (!email || !/^[^@\s]+@[^@\s]+$/.test(email))
    throw new Error('LISA_BOOTSTRAP_EMAIL inválido o ausente.');
  const name = process.env.LISA_BOOTSTRAP_NAME?.trim() || 'Administrador';
  const wsSlug = process.env.LISA_BOOTSTRAP_WORKSPACE?.trim() || 'nxru';
  const wsName = process.env.LISA_BOOTSTRAP_WORKSPACE_NAME?.trim() || 'NXRU';
  const resetPassword = process.argv.includes('--reset-password');
  const withMock = process.argv.includes('--with-mock-provider');

  const password = await readPassword();
  const policyError = validatePasswordPolicy(password);
  if (policyError) throw new Error(policyError);

  const { db, close } = createDb(env.LISA_DATABASE_URL, { max: 2, appName: 'lisa-bootstrap' });
  try {
    let user = await identityRepo.findUserByEmail(db, email);
    if (user && !resetPassword) {
      console.log(`El usuario ${email} ya existe (usa --reset-password para cambiar su clave).`);
    } else if (user) {
      await identityRepo.setUserPassword(db, user.id, await hashPassword(password));
      await identityRepo.deleteUserSessions(db, user.id);
      console.log(`Contraseña actualizada y sesiones revocadas para ${email}.`);
    } else {
      user = await identityRepo.createUser(db, {
        email,
        displayName: name,
        passwordHash: await hashPassword(password),
      });
      console.log(`Usuario administrador creado: ${email}`);
    }

    let ws = await identityRepo.findWorkspaceBySlug(db, wsSlug);
    if (!ws) {
      ws = await identityRepo.createWorkspace(db, { slug: wsSlug, name: wsName });
      console.log(`Workspace creado: ${wsSlug}`);
    }
    await identityRepo.upsertMembership(db, ws.id, user.id, 'admin');
    await usageRepo.insertAudit(db, {
      workspaceId: ws.id,
      actorUserId: null,
      action: 'bootstrap.admin',
      targetType: 'user',
      targetId: user.id,
    });

    if (withMock) {
      if (!env.LISA_ENABLE_MOCK_PROVIDER) {
        console.log('Proveedor mock omitido: LISA_ENABLE_MOCK_PROVIDER no está activo.');
      } else {
        const existing = (await providersRepo.listProviders(db, ws.id)).find(
          (p) => p.provider.kind === 'mock',
        );
        if (!existing) {
          const p = await providersRepo.createProvider(db, {
            workspaceId: ws.id,
            kind: 'mock',
            name: 'Mock local (simulado)',
            baseUrl: null,
            userId: user.id,
          });
          for (const m of MOCK_MODELS) {
            await providersRepo.upsertModel(db, {
              workspaceId: ws.id,
              providerId: p.id,
              modelId: m.id,
              displayName: 'LISA Mock (simulado)',
              capabilities: {
                text: true,
                vision: false,
                audio: false,
                structuredOutput: false,
                toolCalling: false,
                streaming: true,
                embeddings: false,
              },
              contextWindow: 32_000,
              maxOutputTokens: 4_096,
              pricing: null,
              source: 'declared',
            });
          }
          console.log('Proveedor MOCK creado (respuestas simuladas, sin coste).');
        }
      }
    }
    console.log('Bootstrap completado.');
  } finally {
    await close();
  }
}

main().catch((err) => {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
