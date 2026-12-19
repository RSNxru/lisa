import '@fontsource-variable/inter';
import '@fontsource/jetbrains-mono/400.css';
import './globals.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Providers } from './providers';

export const metadata: Metadata = {
  title: { default: 'LISA · Intelligence Systems', template: '%s · LISA' },
  description: 'Plataforma privada de agentes de NXRU.',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: '#080609', colorScheme: 'dark' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es-CL">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
