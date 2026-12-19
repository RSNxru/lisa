import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

/**
 * Cifrado de secretos de proveedores con AES-256-GCM (AEAD de node:crypto).
 * Formato: v1.<keyId>.<iv b64url>.<tag b64url>.<ciphertext b64url>
 * La AAD liga el ciphertext a su workspace y credencial: copiarlo a otra fila
 * hace fallar el descifrado.
 */

export interface KeyRing {
  /** Clave activa para cifrar. */
  current: { id: string; key: Buffer };
  /** Claves antiguas aceptadas solo para descifrar (rotación). */
  previous?: Array<{ id: string; key: Buffer }>;
}

export class SecretBox {
  constructor(private readonly ring: KeyRing) {
    if (ring.current.key.length !== 32) throw new Error('La clave maestra debe tener 32 bytes');
  }

  get keyId(): string {
    return this.ring.current.id;
  }

  static aad(workspaceId: string, credentialId: string, keyId: string): Buffer {
    return Buffer.from(`lisa:cred:v1:${workspaceId}:${credentialId}:${keyId}`, 'utf8');
  }

  encrypt(plaintext: string, ctx: { workspaceId: string; credentialId: string }): string {
    const { id, key } = this.ring.current;
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(SecretBox.aad(ctx.workspaceId, ctx.credentialId, id));
    const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [
      'v1',
      id,
      iv.toString('base64url'),
      tag.toString('base64url'),
      ct.toString('base64url'),
    ].join('.');
  }

  decrypt(payload: string, ctx: { workspaceId: string; credentialId: string }): string {
    const parts = payload.split('.');
    if (parts.length !== 5 || parts[0] !== 'v1')
      throw new Error('Formato de secreto no reconocido');
    const [, keyId, ivB64, tagB64, ctB64] = parts as [string, string, string, string, string];
    const key =
      keyId === this.ring.current.id
        ? this.ring.current.key
        : this.ring.previous?.find((k) => k.id === keyId)?.key;
    if (!key) throw new Error(`Clave de cifrado "${keyId}" no disponible`);
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
    decipher.setAAD(SecretBox.aad(ctx.workspaceId, ctx.credentialId, keyId));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(ctB64, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  }
}

export function secretBoxFromEnv(env: { LISA_MASTER_KEY: string; LISA_MASTER_KEY_ID: string }) {
  return new SecretBox({
    current: { id: env.LISA_MASTER_KEY_ID, key: Buffer.from(env.LISA_MASTER_KEY, 'base64') },
  });
}

// ───────────── tokens de sesión ─────────────

export function generateToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}
