import { Writable } from 'node:stream';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { ConfigError, LOG_REDACT_PATHS, loadEnv } from '../src';

const base = {
  LISA_DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  LISA_REDIS_URL: 'redis://localhost:6379',
  LISA_MASTER_KEY: Buffer.alloc(32, 7).toString('base64'),
};

describe('loadEnv', () => {
  it('aplica valores por defecto seguros', () => {
    const env = loadEnv(base);
    expect(env.LISA_ENABLE_MOCK_PROVIDER).toBe(false);
    expect(env.LISA_ALLOW_PRIVATE_PROVIDER_HOSTS).toBe(false);
    expect(env.LISA_API_HOST).toBe('127.0.0.1');
  });

  it('rechaza una clave maestra de longitud incorrecta sin revelar su valor', () => {
    const secret = Buffer.alloc(16, 1).toString('base64');
    try {
      loadEnv({ ...base, LISA_MASTER_KEY: secret });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigError);
      expect((err as Error).message).toContain('LISA_MASTER_KEY');
      expect((err as Error).message).not.toContain(secret);
    }
  });

  it('producción exige cookies Secure y orígenes https', () => {
    expect(() => loadEnv({ ...base, NODE_ENV: 'production' })).toThrow(/LISA_COOKIE_SECURE/);
    expect(() => loadEnv({ ...base, NODE_ENV: 'production', LISA_COOKIE_SECURE: 'true' })).toThrow(
      /https/,
    );
    expect(
      loadEnv({
        ...base,
        NODE_ENV: 'production',
        LISA_COOKIE_SECURE: 'true',
        LISA_ALLOWED_ORIGINS: 'https://lisa.example.com',
      }).LISA_ALLOWED_ORIGINS,
    ).toEqual(['https://lisa.example.com']);
  });
});

describe('redacción de logs', () => {
  it('censura secretos y cabeceras sensibles', () => {
    const lines: string[] = [];
    const sink = new Writable({
      write(chunk, _enc, cb) {
        lines.push(String(chunk));
        cb();
      },
    });
    const log = pino({ redact: { paths: LOG_REDACT_PATHS, censor: '[REDACTED]' } }, sink);
    log.info({
      body: { password: 'hunter2-very-secret', apiKey: 'sk-live-abc' },
      req: { headers: { authorization: 'Bearer tok', cookie: 'lisa_session=abc' } },
    });
    const out = lines.join('');
    for (const s of ['hunter2-very-secret', 'sk-live-abc', 'Bearer tok', 'lisa_session=abc']) {
      expect(out).not.toContain(s);
    }
    expect(out).toContain('[REDACTED]');
  });
});
