import { describe, expect, it } from 'vitest';
import { UnsafeDestinationError, assertSafeBaseUrl, checkAddress } from '../src';

describe('guardia SSRF', () => {
  it('bloquea siempre metadatos cloud y link-local', () => {
    expect(checkAddress('169.254.169.254', true)).toMatch(/bloqueado/);
    expect(checkAddress('fe80::1', true)).toMatch(/bloqueado/);
    expect(checkAddress('fd00:ec2::254', true)).toMatch(/bloqueado/);
    expect(checkAddress('0.0.0.0', true)).toMatch(/bloqueado/);
    expect(checkAddress('::ffff:169.254.169.254', true)).toMatch(/bloqueado/);
  });

  it('bloquea loopback y privadas salvo autorización explícita', () => {
    for (const ip of [
      '127.0.0.1',
      '10.1.2.3',
      '172.16.0.5',
      '192.168.1.10',
      '100.100.1.1',
      '::1',
      'fd12::1',
    ]) {
      expect(checkAddress(ip, false)).toMatch(/privada|loopback/);
      expect(checkAddress(ip, true)).toBeNull();
    }
  });

  it('permite direcciones públicas', () => {
    expect(checkAddress('8.8.8.8', false)).toBeNull();
    expect(checkAddress('2606:4700:4700::1111', false)).toBeNull();
  });

  it('valida la URL base', () => {
    expect(() => assertSafeBaseUrl('ftp://x.com', { allowPrivate: false })).toThrow(
      UnsafeDestinationError,
    );
    expect(() => assertSafeBaseUrl('https://user:pw@x.com', { allowPrivate: false })).toThrow(
      /credenciales/,
    );
    expect(() => assertSafeBaseUrl('https://x.com/v1?k=1', { allowPrivate: false })).toThrow(
      /query/,
    );
    expect(() =>
      assertSafeBaseUrl('http://169.254.169.254/latest', { allowPrivate: true }),
    ).toThrow();
    expect(() => assertSafeBaseUrl('http://localhost:11434/v1', { allowPrivate: false })).toThrow(
      /loopback/,
    );
    expect(() => assertSafeBaseUrl('http://[::1]:11434/v1', { allowPrivate: false })).toThrow();
    expect(assertSafeBaseUrl('http://localhost:11434/v1', { allowPrivate: true }).hostname).toBe(
      'localhost',
    );
    expect(assertSafeBaseUrl('https://api.example.com/v1', { allowPrivate: false }).pathname).toBe(
      '/v1',
    );
  });
});
