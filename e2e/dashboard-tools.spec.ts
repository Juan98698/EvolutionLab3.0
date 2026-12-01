import { expect, test, type Page } from '@playwright/test';

function trackModules(page: Page) {
  const paths: string[] = [];
  page.on('request', request => paths.push(new URL(request.url()).pathname));
  return (pattern: RegExp) => paths.some(path => pattern.test(path));
}

test('El atleta abre la calculadora bajo demanda y conserva las entradas al volver a abrirla', async ({ page }) => {
  const loaded = trackModules(page);
  await page.addInitScript(() => localStorage.setItem('pwa_push_prompt_dismissed_test-client-id', 'true'));
  await page.goto('/dashboard?preview=coached');
  await expect(page.getByRole('button', { name: 'Entrenar ahora', exact: true })).toBeVisible({ timeout: 20000 });
  expect(loaded(/AddSesion|RMCalculatorModal|ShareableProgressCard|PreWorkoutPrompt|AthletePeriodizationDialog/)).toBe(false);

  const calculator = page.getByRole('button', { name: 'Calculadora 1RM', exact: true }).first();
  await calculator.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'CALCULADORA 1RM', exact: true });
  const weight = dialog.getByRole('spinbutton', { name: /PESO LEVANTADO/ });
  const reps = dialog.getByRole('spinbutton', { name: 'REPETICIONES' });
  await weight.fill('80');
  await reps.fill('10');
  await dialog.getByLabel('FÓRMULA').selectOption('epley');
  await dialog.getByRole('button', { name: 'Calcular 1RM', exact: true }).click();
  await expect(dialog.getByText('106.7', { exact: true })).toBeVisible();
  expect(loaded(/RMCalculatorModal/)).toBe(true);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(calculator).toBeFocused();
  await calculator.click();
  await expect(weight).toHaveValue('80');
  await expect(reps).toHaveValue('10');
  await expect(dialog.getByText('1RM Estimado', { exact: true })).toHaveCount(0);
});

test('La ruta de registro manual del atleta carga su formulario al entrar', async ({ page }) => {
  const loaded = trackModules(page);
  await page.goto('/dashboard?preview=coached&tab=add');
  await expect(page.getByRole('form', { name: 'Registrar Sesión de Entrenamiento' })).toBeVisible({ timeout: 20000 });
  expect(loaded(/AddSesion/)).toBe(true);
});

test('El entrenador abre herramientas y el análisis por ejercicio solo al usarlos', async ({ page }) => {
  const loaded = trackModules(page);
  await page.goto('/trainer?preview=trainer');
  const register = page.getByRole('button', { name: 'Registrar nuevo atleta', exact: true });
  await expect(register).toBeVisible({ timeout: 20000 });
  expect(loaded(/TrainerAuditsTab|TrainerAlertsHub|RegisterClientModal|RegisterSessionModal|EvolutionModal|RMCalculatorModal/)).toBe(false);

  await register.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(loaded(/RegisterClientModal/)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(register).toBeFocused();

  const alerts = page.getByRole('button', { name: 'Alertas del equipo', exact: true });
  await alerts.press('Enter');
  const alertsDialog = page.getByRole('dialog', { name: 'HUB DE ALERTAS', exact: true });
  await expect(alertsDialog.getByText('Valeria R.', { exact: true })).toBeVisible();
  expect(loaded(/TrainerAlertsHub/)).toBe(true);
  await alertsDialog.getByRole('button', { name: 'Cerrar alertas del equipo' }).click();
  await expect(alertsDialog).toBeHidden();
  await expect(alerts).toBeFocused();

  await page.getByRole('button', { name: 'Auditoría / Sesiones' }).click();
  await expect(page.getByRole('heading', { name: /Historial de actividad y auditoría/i })).toBeVisible();
  expect(loaded(/TrainerAuditsTab/)).toBe(true);
  await page.getByRole('button', { name: 'Ver Detalle', exact: false }).click();
  await expect(page.getByText(/Press de banca/i)).toBeVisible();
  await page.getByRole('button', { name: /Análisis por Ejercicio/ }).click();
  await expect(page.getByRole('cell', { name: 'Press de banca', exact: true })).toBeVisible();
});
