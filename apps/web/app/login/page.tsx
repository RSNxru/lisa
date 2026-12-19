'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import type { FormEvent } from 'react';
import { Suspense, useState } from 'react';
import { Emblem, Wordmark } from '@/components/brand';
import { Button, Field, Input } from '@/components/ui';
import { ApiError, post } from '@/lib/api';

/** Solo se aceptan rutas internas como destino tras el login (evita open redirect). */
function safeNext(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/login')) return '/';
  return raw;
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await post('/v1/auth/login', { email, password });
      qc.clear();
      router.replace(safeNext(params.get('next')));
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setError('Demasiados intentos. Espera un minuto antes de volver a intentarlo.');
      } else if (err instanceof ApiError && err.status === 401) {
        setError('Correo o contraseña incorrectos.');
      } else {
        setError(err instanceof Error ? err.message : 'No se pudo iniciar sesión.');
      }
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex w-full flex-col gap-5" noValidate>
      <Field label="Correo" htmlFor="email">
        <Input
          id="email"
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={Boolean(error) || undefined}
        />
      </Field>
      <Field label="Contraseña" htmlFor="password" error={error}>
        <Input
          id="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? 'password-error' : undefined}
        />
      </Field>
      <Button
        type="submit"
        variant="primary"
        busy={busy}
        disabled={!email || !password}
        className="mt-2 w-full"
      >
        Entrar
      </Button>
    </form>
  );
}

export default function LoginPage() {
  return (
    <main className="grid min-h-dvh bg-void lg:grid-cols-[1.1fr_1fr]">
      <section
        className="relative hidden items-center justify-center overflow-hidden lg:flex"
        aria-hidden
      >
        <Emblem size={520} breathe priority />
      </section>
      <section className="flex items-center justify-center border-line px-6 py-12 lg:border-l">
        <div className="flex w-full max-w-sm flex-col gap-10">
          <div className="flex flex-col items-start gap-6">
            <Emblem size={72} breathe priority className="lg:hidden" />
            <Wordmark width={200} />
            <div className="flex flex-col gap-2">
              <h1 className="text-title font-light">Iniciar sesión</h1>
              <p className="text-ink-muted">Acceso privado a la plataforma de agentes de NXRU.</p>
            </div>
          </div>
          <Suspense fallback={null}>
            <LoginForm />
          </Suspense>
          <p className="text-meta text-ink-subtle">
            Las cuentas las crea un administrador del workspace. No hay registro público.
          </p>
        </div>
      </section>
    </main>
  );
}
