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

test('Las alertas muestran títulos largos y mensajes completos en el mismo ancho de lectura', async ({ page }) => {
  if (page.viewportSize()!.width < 768) await page.setViewportSize({ width: 320, height: 640 });
  await page.clock.setFixedTime(new Date('2026-12-01T16:00:00Z'));
  await page.addInitScript(() => localStorage.setItem('e2e:trainer-alerts-layout', '1'));
  await page.goto('/trainer?preview=trainer');
  await page.getByRole('button', { name: 'Alertas del equipo', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'HUB DE ALERTAS', exact: true });
  const valeria = dialog.getByRole('article', { name: 'Valeria Gamboa Hernández de la Torre' });
  const title = dialog.getByText('Extensión de codo con polea por encima de la cabeza', { exact: true });
  const message = dialog.getByText(/^Registraste tu primera sesión de Extensión de codo/);
  await expect(message).toBeVisible();
  await expect(message).toHaveText(/basadas en tu rendimiento real\./);
  const messageElement = await message.elementHandle();
  const { titleBox, messageBox } = await title.evaluate((element, messageElement) => ({
    titleBox: element.getBoundingClientRect().toJSON(),
    messageBox: messageElement.getBoundingClientRect().toJSON(),
  }), messageElement);
  expect(messageBox.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height);
  expect(Math.abs(messageBox.x - titleBox.x)).toBeLessThanOrEqual(1);
  expect(messageBox.width).toBeGreaterThanOrEqual(titleBox.width - 1);
  await expect(dialog.getByText('Valeria Gamboa Hernández de la Torre', { exact: true })).toBeVisible();
  await expect(valeria.locator('time')).toHaveAttribute('datetime', '2026-11-20');
  expect(await valeria.getByText('Inactivo', { exact: true }).evaluate(badge => {
    const range = document.createRange();
    range.selectNodeContents(badge);
    return range.getClientRects().length;
  })).toBe(1);
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
});

test('El entrenador despliega las alertas de un atleta y abre su ficha o el ejercicio exacto', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('e2e:trainer-alerts-layout', '1'));
  await page.goto('/trainer?preview=trainer');

  const search = page.getByRole('searchbox', { name: 'Buscar atleta' });
  const modality = page.getByRole('combobox', { name: 'Modalidad' });
  await search.fill('Santiago');
  await modality.selectOption('presencial');
  const athleteName = 'Valeria Gamboa Hernández de la Torre';
  const athlete = page.getByRole('article', { name: `Atleta ${athleteName}` });
  await expect(athlete).toHaveCount(0);

  const open = page.getByRole('button', { name: 'Alertas del equipo', exact: true });
  const hub = page.getByRole('dialog', { name: 'HUB DE ALERTAS', exact: true });
  const valeria = hub.getByRole('article', { name: athleteName });
  const santiago = hub.getByRole('article', { name: 'Santiago M.' });
  const expand = valeria.getByRole('button', { name: '+12 alertas más', exact: true });
  await open.click();
  await expect(valeria.getByRole('listitem')).toHaveCount(3);
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
  await expand.press('Enter');
  await expect(valeria.getByRole('listitem')).toHaveCount(15);
  await expect(santiago.getByRole('listitem')).toHaveCount(3);
  const collapse = valeria.getByRole('button', { name: 'Ver menos', exact: true });
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');
  await collapse.click();
  await expect(valeria.getByRole('listitem')).toHaveCount(3);
  await expand.click();
  await valeria.getByRole('button', { name: 'Ver evolución de Sentadilla búlgara' }).click();

  const evolution = page.getByRole('dialog', { name: /evolución y reportes/i });
  await expect(hub).toBeHidden();
  await expect(evolution.getByText(athleteName, { exact: true })).toBeVisible();
  await expect(evolution.getByRole('combobox', { name: 'Auditar ejercicio' })).toHaveValue('Sentadilla búlgara');
  await expect(evolution.locator('svg circle')).toHaveCount(1);
  await evolution.getByRole('button', { name: 'Cerrar evolución' }).click();

  await page.getByRole('button', { name: 'Auditoría / Sesiones' }).click();
  await open.click();
  await valeria.getByRole('button', { name: 'Ver atleta', exact: true }).click();
  await expect(hub).toBeHidden();
  await expect(athlete).toBeFocused();
  await expect(athlete).toBeInViewport();
  await expect(search).toHaveValue('');
  await expect(modality).toHaveValue('all');
});
