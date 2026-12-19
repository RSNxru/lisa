'use client';

import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { ApiError } from '@/lib/api';

export function Providers({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [client] = useState(() => {
    const onError = (err: unknown) => {
      // Sesión expirada o revocada en cualquier llamada → volver al login.
      if (
        err instanceof ApiError &&
        err.status === 401 &&
        !location.pathname.startsWith('/login')
      ) {
        router.replace(`/login?next=${encodeURIComponent(location.pathname)}`);
      }
    };
    return new QueryClient({
      queryCache: new QueryCache({ onError }),
      mutationCache: new MutationCache({ onError }),
      defaultOptions: {
        queries: { staleTime: 15_000, refetchOnWindowFocus: false, retry: 1 },
      },
    });
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
