import type { ErrorCode } from '@lisa/contracts';

export class ApiError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const notFound = (what = 'Recurso') =>
  new ApiError(404, 'not_found', `${what} no encontrado.`);
export const forbidden = (msg = 'No tienes permiso para esta acción.') =>
  new ApiError(403, 'forbidden', msg);
export const unauthenticated = () =>
  new ApiError(401, 'unauthenticated', 'Sesión no válida o expirada.');
export const conflict = (msg: string, code: ErrorCode = 'conflict') => new ApiError(409, code, msg);
export const badRequest = (msg: string, details?: unknown) =>
  new ApiError(400, 'bad_request', msg, details);
