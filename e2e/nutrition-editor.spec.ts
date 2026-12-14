import { expect, test } from '@playwright/test';

test('El editor abre las plantillas y la vista previa a petición y restaura las porciones guardadas', async ({ page }) => {
  test.setTimeout(75_000);
  const loaded = new Set<string>();
  page.on('request', request => loaded.add(new URL(request.url()).pathname));
  await page.addInitScript(() => localStorage.setItem('e2e:nutrition-plan-persistence', '1'));
  await page.route('**/rest/v1/planes_nutricionales*', route => route.fulfill({ json: [{
    id: 'plan-tools', cliente_id: 'athlete-valeria', entrenador_id: 'test-trainer-id', activo: true,
    nombre: 'Plan de prueba', modo: 'semanal', target_calorias: 2000, target_proteina_g: 140,
    target_carbohidratos_g: 200, target_grasa_g: 60,
    datos_plan: { modo: 'semanal', days: {
      lunes: { id: 'monday', diaSemana: 'lunes', nombre: 'Lunes', meals: [{
        id: 'breakfast', nombre: 'Desayuno de prueba', orden: 1, horario: '08:00', foods: [{
          id: 'toast', foodId: 'toast', nombre: 'Tostadas de prueba', grupo: 'Cereales y Tubérculos',
          cantidad: 2, cantidadBase: 2, unidad: 'u', calorias: 80, proteina: 2, carbohidratos: 16, grasa: 1,
          caloriasBase: 80, proteinaBase: 2, carbohidratosBase: 16, grasaBase: 1,
        }],
      }] },
    } },
  }] }));

  await page.goto('/trainer?preview=trainer');
  const athlete = page.getByRole('article', { name: 'Atleta Valeria R.' });
  await athlete.getByText('Seguimiento y herramientas').click();
  await athlete.getByRole('button', { name: 'Nutrición', exact: true }).click();
  const planner = page.getByRole('dialog', { name: 'Plan nutricional de Valeria R.' });
  const quantity = planner.getByRole('spinbutton', { name: 'Cantidad de Tostadas de prueba', exact: true });
  await expect(quantity).toHaveValue('2', { timeout: 20_000 });
  expect([...loaded].some(path => /nutritionPdf|nutritionWhatsapp/.test(path))).toBe(false);
  await expect(page.locator('#nutrition-pdf-content, #nutrition-pdf-preview')).toHaveCount(0);

  await planner.getByRole('button', { name: 'Herramientas' }).click();
  await planner.getByTitle('Guardar esta dieta completa como plantilla reusable').click();
  await page.getByPlaceholder('Ej. Definición 2.000 kcal - 4 Comidas').fill('Dieta de prueba guardada');
  await page.getByRole('button', { name: '💾 GUARDAR PLANTILLA', exact: true }).click();
  await expect(page.getByRole('heading', { name: /guardar como plantilla de dieta/i })).toHaveCount(0);
  await expect(page.locator('#nutrition-pdf-content, #nutrition-pdf-preview')).toHaveCount(0);

  await quantity.fill('3');
  await planner.getByTitle('Cargar una plantilla de dieta para este atleta').click();
  const dietCard = page.getByRole('button', { name: /^Dieta de prueba guardada/ });
  await dietCard.getByText('CARGAR PLAN ➔', { exact: true }).click();
  await expect(quantity).toHaveValue('2');

  await planner.getByRole('button', { name: /guardar receta/i }).click();
  await page.getByPlaceholder('Ej. Desayuno Anabólico Avena + Whey').fill('Receta de prueba guardada');
  await page.getByRole('button', { name: '💾 GUARDAR RECETA', exact: true }).click();
  await expect(page.getByRole('heading', { name: /guardar comida como receta/i })).toHaveCount(0);
  await quantity.fill('3');
  await planner.getByRole('button', { name: '📖 Recetas', exact: true }).click();
  const recipe = page.getByText('Receta de prueba guardada', { exact: true });
  const recipeCard = recipe.locator('xpath=ancestor::div[.//button[@title="Reemplaza los alimentos de la comida por los de esta receta"]][1]');
  await recipeCard.getByRole('button', { name: 'Reemplazar', exact: true }).click();
  await expect(quantity).toHaveValue('2');

  await planner.getByRole('button', { name: /Vista Previa PDF|👁️ PDF/i }).click();
  await expect(page.locator('#nutrition-pdf-preview')).toBeVisible();
  await expect(page.locator('#nutrition-pdf-preview')).toContainText('Tostadas de prueba');
  await expect(page.locator('#nutrition-pdf-content')).toHaveCount(0);
  expect([...loaded].some(path => /nutritionPdf|nutritionWhatsapp/.test(path))).toBe(false);
});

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
