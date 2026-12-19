import dns from 'node:dns';
import { BlockList, isIP } from 'node:net';
import type { LookupFunction } from 'node:net';
import { Agent } from 'undici';

/**
 * Guardia de destino para URLs de proveedores (SSRF).
 *
 * - Siempre bloqueados: link-local / metadatos cloud, "this network", multicast,
 *   broadcast, reservados y documentación.
 * - Loopback y redes privadas (RFC1918, ULA, CGNAT/Tailscale) solo si
 *   `allowPrivate` (necesario para Ollama en la LAN o vía red privada).
 * - La validación se repite en el momento de conectar (lookup del socket), por lo
 *   que un cambio de DNS posterior (rebinding) no evade la regla.
 */

const ALWAYS_BLOCKED = new BlockList();
ALWAYS_BLOCKED.addSubnet('0.0.0.0', 8, 'ipv4');
ALWAYS_BLOCKED.addSubnet('169.254.0.0', 16, 'ipv4'); // link-local + 169.254.169.254 (metadatos)
ALWAYS_BLOCKED.addSubnet('192.0.0.0', 24, 'ipv4');
ALWAYS_BLOCKED.addSubnet('192.0.2.0', 24, 'ipv4');
ALWAYS_BLOCKED.addSubnet('198.18.0.0', 15, 'ipv4');
ALWAYS_BLOCKED.addSubnet('198.51.100.0', 24, 'ipv4');
ALWAYS_BLOCKED.addSubnet('203.0.113.0', 24, 'ipv4');
ALWAYS_BLOCKED.addSubnet('224.0.0.0', 4, 'ipv4'); // multicast
ALWAYS_BLOCKED.addSubnet('240.0.0.0', 4, 'ipv4'); // reservado + broadcast
ALWAYS_BLOCKED.addAddress('::', 'ipv6');
ALWAYS_BLOCKED.addSubnet('fe80::', 10, 'ipv6'); // link-local
ALWAYS_BLOCKED.addSubnet('ff00::', 8, 'ipv6'); // multicast
ALWAYS_BLOCKED.addSubnet('2001:db8::', 32, 'ipv6'); // documentación
ALWAYS_BLOCKED.addAddress('fd00:ec2::254', 'ipv6'); // metadatos AWS IPv6

const PRIVATE = new BlockList();
PRIVATE.addSubnet('127.0.0.0', 8, 'ipv4');
PRIVATE.addSubnet('10.0.0.0', 8, 'ipv4');
PRIVATE.addSubnet('172.16.0.0', 12, 'ipv4');
PRIVATE.addSubnet('192.168.0.0', 16, 'ipv4');
PRIVATE.addSubnet('100.64.0.0', 10, 'ipv4'); // CGNAT (Tailscale)
PRIVATE.addAddress('::1', 'ipv6');
PRIVATE.addSubnet('fc00::', 7, 'ipv6'); // ULA

export class UnsafeDestinationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsafeDestinationError';
  }
}

/** Normaliza IPv4 mapeada en IPv6 (::ffff:a.b.c.d) a IPv4. */
function normalize(address: string): { address: string; family: 'ipv4' | 'ipv6' } {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return { address: mapped[1]!, family: 'ipv4' };
  return { address, family: isIP(address) === 6 ? 'ipv6' : 'ipv4' };
}

export function checkAddress(address: string, allowPrivate: boolean): string | null {
  const { address: a, family } = normalize(address);
  if (ALWAYS_BLOCKED.check(a, family)) return `destino bloqueado (${a})`;
  if (!allowPrivate && PRIVATE.check(a, family)) {
    return `destino de red privada/loopback no permitido (${a})`;
  }
  return null;
}

/** Validación sintáctica + del literal IP. La resolución DNS se valida al conectar. */
export function assertSafeBaseUrl(raw: string, opts: { allowPrivate: boolean }): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeDestinationError('URL inválida');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new UnsafeDestinationError('solo se permiten URLs http(s)');
  }
  if (url.username || url.password) {
    throw new UnsafeDestinationError('la URL no puede contener credenciales');
  }
  if (url.search || url.hash) {
    throw new UnsafeDestinationError('la URL base no puede tener query ni fragmento');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) {
    const problem = checkAddress(host, opts.allowPrivate);
    if (problem) throw new UnsafeDestinationError(problem);
  } else if (!opts.allowPrivate && (host === 'localhost' || host.endsWith('.localhost'))) {
    throw new UnsafeDestinationError('destino loopback no permitido');
  }
  return url;
}

export function guardedLookup(allowPrivate: boolean): LookupFunction {
  return (hostname, options, callback) => {
    dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return callback(err, '', 0);
      const list = addresses as dns.LookupAddress[];
      for (const a of list) {
        const problem = checkAddress(a.address, allowPrivate);
        if (problem) {
          return callback(new UnsafeDestinationError(problem), '', 0);
        }
      }
      if ((options as dns.LookupOptions).all) {
        return (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, list);
      }
      const first = list[0];
      if (!first) return callback(new UnsafeDestinationError('sin direcciones'), '', 0);
      callback(null, first.address, first.family);
    });
  };
}

/** Dispatcher HTTP con la guardia aplicada en cada conexión. */
export function createGuardedDispatcher(allowPrivate: boolean): Agent {
  return new Agent({
    connect: { lookup: guardedLookup(allowPrivate), timeout: 10_000 },
    headersTimeout: 60_000,
    bodyTimeout: 120_000,
  });
}
