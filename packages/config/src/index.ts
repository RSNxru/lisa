import { z } from 'zod';

/**
 * Configuración validada de LISA. Se lee una sola vez al arrancar cada proceso.
 * Un valor inválido detiene el arranque con un mensaje que nombra la variable,
 * nunca su contenido (puede ser un secreto).
 */

const bool = (def: boolean) =>
  z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => (v === undefined ? def : v === 'true' || v === '1'));

const base64Key = z.string().refine((v) => Buffer.from(v, 'base64').length === 32, {
  message: 'debe ser exactamente 32 bytes codificados en base64',
});

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    LISA_LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

    LISA_DATABASE_URL: z.string().url(),
    LISA_REDIS_URL: z.string().url(),
    LISA_REDIS_PREFIX: z
      .string()
      .regex(/^[a-z0-9-]+$/)
      .default('lisa'),

    LISA_MASTER_KEY: base64Key,
    LISA_MASTER_KEY_ID: z
      .string()
      .regex(/^[a-zA-Z0-9-]{1,32}$/)
      .default('k1'),

    LISA_API_HOST: z.string().default('127.0.0.1'),
    LISA_API_PORT: z.coerce.number().int().min(1).max(65535).default(4310),
    LISA_ALLOWED_ORIGINS: z
      .string()
      .default('http://127.0.0.1:4300,http://localhost:4300')
      .transform((v) =>
        v
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    LISA_TRUST_PROXY: bool(false),
    LISA_COOKIE_SECURE: bool(false),
    LISA_EXPOSE_OPENAPI: bool(true),

    LISA_ENABLE_MOCK_PROVIDER: bool(false),
    LISA_ALLOW_PRIVATE_PROVIDER_HOSTS: bool(false),

    LISA_RUN_TIMEOUT_MS: z.coerce.number().int().min(5_000).max(900_000).default(120_000),
    LISA_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(64).default(4),
    LISA_DEFAULT_TIMEZONE: z.string().default('America/Santiago'),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      if (!env.LISA_COOKIE_SECURE) {
        ctx.addIssue({
          code: 'custom',
          path: ['LISA_COOKIE_SECURE'],
          message: 'debe ser true en producción',
        });
      }
      if (env.LISA_ALLOWED_ORIGINS.some((o) => !o.startsWith('https://'))) {
        ctx.addIssue({
          code: 'custom',
          path: ['LISA_ALLOWED_ORIGINS'],
          message: 'en producción solo se permiten orígenes https://',
        });
      }
    }
  });

export type LisaEnv = z.infer<typeof EnvSchema>;

export class ConfigError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Configuración inválida:\n - ${issues.join('\n - ')}`);
    this.name = 'ConfigError';
  }
}

export function loadEnv(source: Record<string, string | undefined> = process.env): LisaEnv {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    // Solo se reporta la ruta y el motivo: jamás el valor recibido.
    throw new ConfigError(
      parsed.error.issues.map((i) => `${i.path.join('.') || '(raíz)'}: ${i.message}`),
    );
  }
  return parsed.data;
}

/** Nombres compartidos de cola y canales Redis (API ↔ worker). */
export function busNames(prefix: string) {
  return {
    queuePrefix: `${prefix}-bull`,
    runsQueue: 'runs',
    runChannel: (runId: string) => `${prefix}:run:${runId}`,
    cancelChannel: `${prefix}:run-cancel`,
  };
}

/** Rutas de log que nunca deben escribirse en claro. */
export const LOG_REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  'headers.authorization',
  'headers.cookie',
  '*.password',
  '*.passwordHash',
  '*.apiKey',
  '*.token',
  '*.secret',
  '*.ciphertext',
  '*.authorization',
];
