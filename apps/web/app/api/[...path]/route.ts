import type { NextRequest } from 'next/server';

/**
 * Proxy de mismo origen hacia la API de LISA (solo desarrollo y despliegues sin
 * proxy inverso; en producción Caddy enruta /api/* directamente a la API).
 * Mantiene las cookies como first-party y transmite SSE sin buffering.
 */
export const dynamic = 'force-dynamic';

const API = process.env.LISA_API_INTERNAL_URL ?? 'http://127.0.0.1:4310';
const FORWARD_REQ = [
  'cookie',
  'content-type',
  'origin',
  'referer',
  'last-event-id',
  'accept',
  'user-agent',
];
const FORWARD_RES = [
  'content-type',
  'cache-control',
  'x-request-id',
  'x-accel-buffering',
  'retry-after',
];

async function handler(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  if (path[0] !== 'v1' || path.some((p) => p === '..' || p.includes('\\'))) {
    return Response.json(
      { error: { code: 'not_found', message: 'Ruta no encontrada.', requestId: '' } },
      { status: 404 },
    );
  }
  const target = `${API}/${path.map(encodeURIComponent).join('/')}${new URL(req.url).search}`;
  const headers = new Headers();
  for (const h of FORWARD_REQ) {
    const v = req.headers.get(h);
    if (v) headers.set(h, v);
  }
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) headers.set('x-forwarded-for', fwd);

  const hasBody = !['GET', 'HEAD'].includes(req.method);
  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: req.method,
      headers,
      body: hasBody ? await req.arrayBuffer() : undefined,
      redirect: 'manual',
      cache: 'no-store',
      signal: req.signal,
    });
  } catch {
    return Response.json(
      { error: { code: 'internal', message: 'La API de LISA no responde.', requestId: '' } },
      { status: 502 },
    );
  }
  const out = new Headers();
  for (const h of FORWARD_RES) {
    const v = upstream.headers.get(h);
    if (v) out.set(h, v);
  }
  for (const c of upstream.headers.getSetCookie()) out.append('set-cookie', c);
  return new Response(upstream.body, { status: upstream.status, headers: out });
}

export { handler as GET, handler as POST, handler as PATCH, handler as PUT, handler as DELETE };
