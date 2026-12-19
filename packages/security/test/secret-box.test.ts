import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SecretBox, generateToken, hashToken } from '../src';

const ctx = { workspaceId: 'ws-a', credentialId: 'cred-1' };

describe('SecretBox (AES-256-GCM)', () => {
  const key = randomBytes(32);
  const box = new SecretBox({ current: { id: 'k1', key } });

  it('cifra y descifra', () => {
    const ct = box.encrypt('sk-test-123', ctx);
    expect(ct.startsWith('v1.k1.')).toBe(true);
    expect(ct).not.toContain('sk-test-123');
    expect(box.decrypt(ct, ctx)).toBe('sk-test-123');
  });

  it('IV aleatorio: mismo texto produce ciphertexts distintos', () => {
    expect(box.encrypt('a', ctx)).not.toBe(box.encrypt('a', ctx));
  });

  it('AAD: copiar el ciphertext a otro workspace/credencial falla', () => {
    const ct = box.encrypt('secret', ctx);
    expect(() => box.decrypt(ct, { ...ctx, workspaceId: 'ws-b' })).toThrow();
    expect(() => box.decrypt(ct, { ...ctx, credentialId: 'cred-2' })).toThrow();
  });

  it('detecta manipulación', () => {
    const ct = box.encrypt('secret', ctx).split('.');
    const body = Buffer.from(ct[4]!, 'base64url');
    body[0] = body[0]! ^ 0xff;
    ct[4] = body.toString('base64url');
    expect(() => box.decrypt(ct.join('.'), ctx)).toThrow();
  });

  it('rotación: descifra con clave anterior y cifra con la nueva', () => {
    const old = box.encrypt('legacy', ctx);
    const rotated = new SecretBox({
      current: { id: 'k2', key: randomBytes(32) },
      previous: [{ id: 'k1', key }],
    });
    expect(rotated.decrypt(old, ctx)).toBe('legacy');
    expect(rotated.encrypt('x', ctx).startsWith('v1.k2.')).toBe(true);
  });

  it('clave desconocida falla con mensaje claro', () => {
    const other = new SecretBox({ current: { id: 'k9', key: randomBytes(32) } });
    expect(() => other.decrypt(box.encrypt('x', ctx), ctx)).toThrow(/k1/);
  });
});

describe('tokens de sesión', () => {
  it('32 bytes aleatorios y hash estable', () => {
    const t = generateToken();
    expect(Buffer.from(t, 'base64url')).toHaveLength(32);
    expect(hashToken(t)).toBe(hashToken(t));
    expect(hashToken(t)).not.toBe(t);
  });
});
