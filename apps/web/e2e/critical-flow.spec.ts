import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

/**
 * Credenciales de la cuenta de desarrollo: variables de entorno o el archivo
 * local que genera scripts/dev-setup.mjs (gitignored). Nunca se imprimen.
 */
function credentials(): { email: string; password: string } {
  if (process.env.LISA_E2E_EMAIL && process.env.LISA_E2E_PASSWORD) {
    return { email: process.env.LISA_E2E_EMAIL, password: process.env.LISA_E2E_PASSWORD };
  }
  const file = path.resolve(process.cwd(), '../../infra/dev/dev-credentials.local');
  return JSON.parse(readFileSync(file, 'utf8'));
}

test('sin sesión, el panel redirige al login', async ({ page }) => {
  await page.goto('/agents');
  await expect(page).toHaveURL(/\/login\?next=%2Fagents/);
  await expect(page.getByRole('heading', { name: 'Iniciar sesión' })).toBeVisible();
});

test('credenciales incorrectas muestran un error sin revelar cuál falló', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Correo').fill('nadie@lisa.test');
  await page.getByLabel('Contraseña').fill('incorrecta-123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.locator('#password-error')).toContainText(/incorrectos|intentos/);
});

test('crear, publicar, conversar y recuperar el historial tras recargar', async ({ page }) => {
  const { email, password } = credentials();
  const suffix = Date.now().toString(36);
  const name = `E2E Agente ${suffix}`;
  const message = `Prueba E2E ${suffix}`;

  // Login
  await page.goto('/login');
  await page.getByLabel('Correo').fill(email);
  await page.getByLabel('Contraseña').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Control Center' })).toBeVisible();

  // Crear agente
  await page.getByRole('link', { name: 'Agent Studio' }).click();
  await page.getByRole('button', { name: 'Nuevo agente' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Nombre').fill(name);
  await expect(dialog.getByLabel('Identificador')).toHaveValue(`e2e-agente-${suffix}`);
  await dialog.getByRole('button', { name: 'Crear agente' }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();

  // Configurar: propósito + proveedor mock + modelo (sin guardar entre pestañas)
  await page.getByLabel('Propósito').fill('Verificar el flujo crítico de LISA de punta a punta.');
  await page.getByRole('tab', { name: 'Modelo' }).click();
  const provider = page.getByLabel('Proveedor');
  const mockValue = await provider
    .locator('option', { hasText: /simulado|mock/i })
    .first()
    .getAttribute('value');
  expect(mockValue, 'se necesita un proveedor mock (pnpm dev:setup)').toBeTruthy();
  await provider.selectOption(mockValue!);
  await page.locator('select#m-model').selectOption({ index: 1 });
  await page.getByRole('tab', { name: 'Perfil' }).click();
  await expect(page.getByLabel('Propósito')).toHaveValue(/flujo crítico/);
  await expect(page.getByText('La configuración está lista para publicarse.')).toBeVisible();

  // Publicar (guarda antes)
  await page.getByRole('button', { name: 'Publicar', exact: true }).click();
  await page.getByRole('button', { name: 'Guardar y publicar' }).click();
  await expect(page.getByText('Publicado v1')).toBeVisible();

  // Conversar
  await page.getByRole('tab', { name: 'Probar' }).click();
  await page.getByRole('button', { name: 'Nueva conversación' }).click();
  await expect(page.getByText('Escribe el primer mensaje')).toBeVisible();
  await page.getByLabel(`Mensaje para ${name}`).fill(message);
  await page.getByRole('button', { name: 'Enviar' }).click();
  const chat = page.getByLabel('Mensajes');
  await expect(chat.getByText(message, { exact: true })).toBeVisible();
  await expect(chat.getByText(/\[MOCK\] Respuesta simulada/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Enviar' })).toBeVisible(); // terminó (ya no muestra Detener)
  await expect(page.getByText('Simulado').first()).toBeVisible();

  // Recargar: el historial persiste
  await page.reload();
  await page.getByRole('tab', { name: 'Probar' }).click();
  await expect(chat.getByText(message, { exact: true })).toBeVisible();
  await expect(chat.getByText(new RegExp(`Eco: «${message}»`))).toBeVisible();

  // Cerrar sesión: el panel deja de ser accesible
  await page.getByRole('button', { name: /Salir|Cerrar sesión/ }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto('/agents');
  await expect(page).toHaveURL(/\/login/);
});
