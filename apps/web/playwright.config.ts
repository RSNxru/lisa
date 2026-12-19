import { defineConfig, devices } from '@playwright/test';

/**
 * E2E del flujo crítico contra un stack local en marcha (api + worker + web con
 * el proveedor mock habilitado). Ver docs/TESTING.md.
 *
 * PLAYWRIGHT_CHANNEL=msedge usa el navegador ya instalado en vez de descargar
 * el Chromium de Playwright.
 */
const channel = process.env.PLAYWRIGHT_CHANNEL;

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.LISA_E2E_BASE_URL ?? 'http://127.0.0.1:4300',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    locale: 'es-CL',
    timezoneId: 'America/Santiago',
  },
  projects: [
    {
      name: 'desktop',
      use: {
        ...devices['Desktop Chrome'],
        ...(channel ? { channel } : {}),
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
});
