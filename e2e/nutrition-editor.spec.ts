import { expect, test } from '@playwright/test';

test('El entrenador dispone de espacio para agregar alimentos y puede elegir su categoría', async ({ page }) => {
  test.setTimeout(75_000);
  const viewport = page.viewportSize();
  if (viewport && viewport.width < 768) await page.setViewportSize({ width: 320, height: 640 });
  await page.route('**/api/food-search?*', route => route.fulfill({ json: { products: [
    { code: '7701101359419', product_name: 'Lasaña Boloñesa', brands: 'Zenú', nutriments: {} },
    { code: '7701101359433', product_name: 'Lasaña Mixta', brands: 'Zenú', nutriments: {
      'energy-kcal_100g': 150, proteins_100g: 9.06, carbohydrates_100g: 15.3, fat_100g: 5.94,
    } },
  ] } }));
  await page.goto('/trainer?preview=trainer');
  const athlete = page.getByRole('article', { name: 'Atleta Valeria R.' });
  await athlete.getByText('Seguimiento y herramientas').click();
  await athlete.getByRole('button', { name: 'Nutrición', exact: true }).click();
  const planner = page.getByRole('dialog', { name: 'Plan nutricional de Valeria R.' });
  await expect(planner).toBeVisible({ timeout: 20_000 });
  const metas = planner.getByRole('button', { name: /^Metas/ });
  const tools = planner.getByRole('button', { name: 'Herramientas' });
  const add = planner.getByRole('button', { name: /Agregar alimento/i }).first();
  await expect(metas).toHaveAttribute('aria-expanded', 'false');
  await expect(tools).toHaveAttribute('aria-expanded', 'false');
  await expect(add).toBeInViewport();
  expect(await planner.locator('.nutrition-modal-content-area').evaluate(el => el.clientHeight / el.parentElement!.clientHeight)).toBeGreaterThan(0.65);
  await tools.click();
  await expect(planner.getByRole('button', { name: /Vista Previa PDF|^.* PDF$/i }).first()).toBeVisible();
  await metas.click();
  await expect(tools).toHaveAttribute('aria-expanded', 'false');
  await expect(planner.getByText('🔥 CALORÍAS', { exact: true })).toBeVisible();
  await metas.click();

  await add.click();
  const selector = page.getByRole('dialog', { name: /Agregar alimento a/ });
  await selector.getByRole('button', { name: /Supermercado/i }).click();
  await selector.getByRole('textbox', { name: 'Buscar producto en supermercado' }).fill('Zenú');
  await selector.getByRole('button', { name: 'Buscar', exact: true }).click();
  await expect(selector.getByText('Lasaña Boloñesa (Zenú)', { exact: true })).toHaveCount(0);
  await selector.getByRole('button', { name: /Lasaña Mixta/ }).click();
  await selector.getByRole('button', { name: /Agregar a/i }).click();
  await expect(planner.locator('.nutrition-editor-body').getByText('Lasaña Mixta (Zenú)', { exact: true })).toBeVisible();

  await add.click();
  await selector.getByRole('button', { name: /Crear/i }).click();
  await selector.getByLabel('Nombre del alimento o receta').fill('Yogur casero QA');
  await selector.getByLabel('Categoría').selectOption('Lácteos y Quesos');
  await selector.getByLabel('Proteína (g)').fill('10');
  await selector.getByLabel('Carbohidratos (g)').fill('8');
  await selector.getByLabel('Grasa (g)').fill('2');
  await selector.getByRole('button', { name: /Guardar alimento en mi biblioteca/i }).click();
  const filter = selector.getByTitle('Filtrar por categoría o grupo de alimentos');
  await expect(filter).toHaveValue('Mis Alimentos');
  await filter.selectOption('Lácteos y Quesos');
  await expect(selector.getByRole('button', { name: /Yogur casero QA/ })).toBeVisible();
  await selector.getByRole('button', { name: /Agregar a/i }).click();
  await expect(planner.locator('.nutrition-editor-body').getByText('Yogur casero QA', { exact: true })).toBeVisible();
});
