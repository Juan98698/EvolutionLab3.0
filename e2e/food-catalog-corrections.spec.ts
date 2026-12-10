import { test, expect, type Page } from '@playwright/test';

test('La corrección de administración desbloquea la ficha y llega a otras sesiones', async ({ browser, page }) => {
  test.setTimeout(75_000);
  const name = 'Salsa de tomate frito Receta';
  const report = {
    id: '11111111-aaaa-4aaa-aaaa-111111111111',
    alimento_id: 'evo_food_1143', tipo: 'macros', detalle: 'Falta la tabla de referencia.',
    ficha: { nombre: name, grupo: 'Bebidas y Varios', cantidadBase: 100, unidad: 'gr',
      caloriasBase: 0, proteinaBase: 0, carbohidratosBase: 0, grasaBase: 0 },
    creado_at: '2026-12-10T12:00:00Z', revisado: false,
  };
  let correction: Record<string, unknown> | undefined;
  let submission: unknown;

  async function configure(session: Page) {
    await session.addInitScript(() => localStorage.setItem('e2e:food-corrections', '1'));
    await session.route('**/rest/v1/correcciones_alimentos?*', async route => {
      await route.fulfill({ json: correction ? [correction] : [] });
    });
    await session.route('**/rest/v1/reportes_alimentos?*', async route => {
      const reviewed = new URL(route.request().url()).searchParams.get('revisado') === 'eq.true';
      await route.fulfill({ json: report.revisado === reviewed ? [report] : [] });
    });
    await session.route('**/rest/v1/rpc/guardar_correccion_alimento', async route => {
      if (route.request().method() !== 'POST') return route.fulfill({ status: 204 });
      const data = route.request().postDataJSON();
      submission = data;
      correction = { clave: report.alimento_id, alimento_id: report.alimento_id,
        nombre: name, marca: null, version: 1, ...data.p_ficha };
      report.revisado = true;
      await route.fulfill({ status: 204 });
    });
  }

  const getSelector = (session: Page) => session.getByRole('dialog', { name: /Agregar alimento a/ });
  async function openSelector(session: Page) {
    await session.goto('/trainer?preview=trainer', { waitUntil: 'domcontentloaded' });
    const athlete = session.getByRole('article', { name: 'Atleta Valeria R.' });
    await athlete.getByText('Seguimiento y herramientas').click();
    await athlete.getByRole('button', { name: 'Nutrición', exact: true }).click();
    const planner = session.getByRole('dialog', { name: 'Plan nutricional de Valeria R.' });
    await planner.getByRole('button', { name: /Agregar alimento/i }).first().click();
    const selector = getSelector(session);
    await selector.getByPlaceholder('Buscar alimento por nombre, marca o código').fill(name);
    return selector.getByRole('button', { name: new RegExp(name) });
  }

  const layout = page.viewportSize();
  const other = await browser.newContext({ viewport: layout ?? undefined });
  try {
    await configure(page);
    await page.clock.install();
    const before = await openSelector(page);
    await expect(before).toContainText('Ficha por verificar');
    await before.click();
    await expect(getSelector(page).getByRole('button', { name: /agregar a/i })).toHaveCount(0);

    const admin = await other.newPage();
    await configure(admin);
    await admin.goto('/admin?preview=admin', { waitUntil: 'domcontentloaded' });
    await admin.getByRole('button', { name: 'Reportes de alimentos', exact: true }).click();
    await admin.getByRole('button', { name: 'Corregir ficha', exact: true }).click();
    await expect(admin.getByLabel('Calorías (kcal)')).toHaveValue('');
    await admin.getByLabel('Unidad de medida').selectOption('ml');
    await admin.getByLabel('Calorías (kcal)').fill('80');
    await admin.getByLabel('Proteína (g)').fill('2');
    await admin.getByLabel('Carbohidratos (g)').fill('9');
    await admin.getByLabel('Grasa (g)').fill('4');
    await admin.getByLabel('Tamaño de porción (opcional)').fill('30');
    await admin.getByRole('button', { name: 'Guardar corrección' }).click();
    await expect.poll(() => submission).toMatchObject({
      p_reporte_id: report.id, p_version: 0,
      p_ficha: { unidad: 'ml', cantidad_base: 100, cantidad_porcion: 30, calorias: 80,
        proteina: 2, carbohidratos: 9, grasa: 4 },
    });
    await expect(admin.getByText('Corrección publicada en el catálogo.')).toBeVisible();
    const reports = admin.getByRole('region', { name: 'Reportes del catálogo' });
    await reports.getByLabel('Estado').selectOption('reviewed', { timeout: 10000 });
    const reviewed = reports.getByRole('article').filter({ hasText: name });
    await expect(reviewed).toBeVisible();
    await expect(reviewed.getByRole('button', { name: 'Marcar como revisado' })).toHaveCount(0);

    await page.bringToFront();
    await page.clock.fastForward(31_000);
    await expect(before).toContainText('80 kcal');
    const secondContext = await browser.newContext({ viewport: layout ?? undefined });
    try {
      const secondCoach = await secondContext.newPage();
      await configure(secondCoach);
      const updated = await openSelector(secondCoach);
      await expect(updated).toContainText('80 kcal');
      await expect(updated).toContainText('Base: 100 ml');
      await updated.click();
      const selector = getSelector(secondCoach);
      await expect(selector.getByLabel('Cantidad a agregar')).toHaveValue('30');
      await expect(selector.getByText('24 kcal', { exact: true })).toBeVisible();
      await selector.getByRole('button', { name: /agregar a/i }).click();
      const planner = secondCoach.getByRole('dialog', { name: 'Plan nutricional de Valeria R.' });
      await expect(planner.locator('.nutrition-editor-body').getByText(name, { exact: true })).toBeVisible();
    } finally {
      await secondContext.close();
    }
  } finally {
    await other.close();
  }
});
