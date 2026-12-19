import { hash, verify } from '@node-rs/argon2';

/**
 * Argon2id con parámetros recomendados por OWASP (m=19 MiB, t=2, p=1).
 * La biblioteca genera la sal y codifica los parámetros en el hash (PHC string).
 */
const OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1, outputLen: 32 } as const;

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 256;

export function validatePasswordPolicy(password: string): string | null {
  if (password.length < PASSWORD_MIN)
    return `La contraseña debe tener al menos ${PASSWORD_MIN} caracteres.`;
  if (password.length > PASSWORD_MAX)
    return `La contraseña no puede superar ${PASSWORD_MAX} caracteres.`;
  return null;
}

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

/** Hash de relleno para igualar el tiempo de respuesta cuando el usuario no existe. */
let dummyHash: Promise<string> | null = null;
export async function burnPasswordTime(password: string): Promise<void> {
  dummyHash ??= hashPassword('lisa-dummy-password-for-timing');
  await verifyPassword(await dummyHash, password);
}
