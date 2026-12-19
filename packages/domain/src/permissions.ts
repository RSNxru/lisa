/**
 * Matriz de permisos de LISA. Deny-by-default: cualquier permiso que no aparezca
 * explícitamente para un rol queda denegado. El rol efectivo SIEMPRE se obtiene
 * en el servidor desde `memberships`; nunca del cliente ni de la salida de un LLM.
 */

export const ROLES = ['admin', 'editor', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  'workspace:read',
  'agents:read',
  'agents:write',
  'agents:publish',
  'conversations:read',
  'conversations:write',
  'runs:read',
  'runs:cancel',
  'providers:read',
  'providers:write',
  'providers:test',
  'usage:read',
  'audit:read',
  'members:manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const MATRIX: Record<Role, ReadonlySet<Permission>> = {
  admin: new Set(PERMISSIONS),
  editor: new Set<Permission>([
    'workspace:read',
    'agents:read',
    'agents:write',
    'agents:publish',
    'conversations:read',
    'conversations:write',
    'runs:read',
    'runs:cancel',
    'providers:read',
    'usage:read',
  ]),
  viewer: new Set<Permission>([
    'workspace:read',
    'agents:read',
    'conversations:read',
    'runs:read',
    'providers:read',
  ]),
};

export function can(role: Role | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  const set = MATRIX[role];
  return set ? set.has(permission) : false;
}

export function permissionsFor(role: Role): Permission[] {
  return PERMISSIONS.filter((p) => MATRIX[role].has(p));
}
