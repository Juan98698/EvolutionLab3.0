import { expect, test } from '@playwright/test';

test('El entrenador puede reportar una ficha dudosa desde una pantalla estrecha', async ({ page }) => {
  const viewport = page.viewportSize();
  if (viewport && viewport.width < 768) await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/trainer?preview=trainer');
  const athlete = page.getByRole('article', { name: 'Atleta Valeria R.' });
  await athlete.getByText('Seguimiento y herramientas').click();
  await athlete.getByRole('button', { name: 'Nutrición', exact: true }).click();
  const planner = page.getByRole('dialog', { name: 'Plan nutricional de Valeria R.' });
  await planner.getByRole('button', { name: /Agregar alimento/i }).first().click();

  const selector = page.getByRole('dialog', { name: /Agregar alimento a/ });
  await selector.getByPlaceholder('Buscar alimento por nombre, marca o código').fill('salsa de tomate frito receta');
  const sauce = selector.getByRole('button', { name: /Salsa de tomate frito Receta/ });
  await expect(sauce).toContainText('Ficha por verificar');
  await sauce.click();
  await expect(selector.getByRole('button', { name: /agregar a/i })).toHaveCount(0);
  await selector.getByRole('button', { name: 'Reportar un error' }).click();
  await selector.getByLabel('¿Qué dato está mal?').selectOption('unidad');
  await selector.getByLabel('Detalles (opcional)').fill('Confirmar la unidad en la etiqueta.');
  const send = selector.getByRole('button', { name: 'Enviar reporte' });
  await send.scrollIntoViewIfNeeded();
  await expect(send).toBeInViewport();
  await send.click();
  await expect(selector.getByText('Reporte enviado para revisión.')).toBeVisible();
});

test('El entrenador vuelve a Mi equipo y recupera el borrador al abrir Nutrición', async ({ page }) => {
  test.setTimeout(75_000);
  await page.addInitScript(() => {
    if (sessionStorage.getItem('legacy-nutrition-session-seeded')) return;
    sessionStorage.setItem('legacy-nutrition-session-seeded', 'true');
    localStorage.setItem('evolution_active_nutrition_session', JSON.stringify({
      trainerId: 'test-trainer-id',
      atleta: { id: 'athlete-valeria', nombre: 'Valeria R.' },
      valuation: null,
      timestamp: Date.now(),
    }));
  });

  const team = page.getByRole('heading', { name: 'Tu equipo se mueve.' });
  const planner = page.getByRole('dialog', { name: 'Plan nutricional de Valeria R.' });
  const openPlanner = async () => {
    const athlete = page.getByRole('article', { name: 'Atleta Valeria R.' });
    await athlete.getByText('Seguimiento y herramientas').click();
    await athlete.getByRole('button', { name: 'Nutrición', exact: true }).click();
    await expect(planner).toBeVisible({ timeout: 20_000 });
  };

  await page.goto('/login?preview=trainer');
  await expect(team).toBeVisible({ timeout: 20_000 });
  await expect(page).toHaveURL(/\/trainer$/);
  await expect(page.locator('.studio-topline')).toContainText('Mi espacio / Mi equipo');
  await expect(planner).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('evolution_active_nutrition_session'))).toBeNull();

  await openPlanner();
  await planner.getByRole('button', { name: /Martes/ }).click();
  const firstMeal = planner.getByTitle('Haz clic para cambiar el nombre de la comida').first();
  const draftMealName = 'Desayuno guardado en borrador';
  await firstMeal.fill(draftMealName);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('evolution_nutrition_work_test-trainer-id:athlete-valeria'))).toContain(draftMealName);

  await page.goto('/?preview=trainer');
  await expect(team).toBeVisible({ timeout: 20_000 });
  await expect(page).toHaveURL(/\/trainer$/);
  await expect(planner).toHaveCount(0);
  await openPlanner();
  await expect(firstMeal).toHaveValue(draftMealName);
});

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
  await expect(selector.getByRole('button', { name: /^Yogur casero QA/, pressed: true })).toBeVisible();
  await selector.getByRole('button', { name: /Agregar a/i }).click();
  await expect(planner.locator('.nutrition-editor-body').getByText('Yogur casero QA', { exact: true })).toBeVisible();
});
