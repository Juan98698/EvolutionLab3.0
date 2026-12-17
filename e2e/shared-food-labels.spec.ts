import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import type { NutritionPlan } from '../src/types/nutrition.types';
import { mockBarcodeCamera } from './support/barcodeCamera';

const barcode = '7701101361344';
function labelPicture(name: string) {
  return { name, mimeType: 'image/png', buffer: readFileSync(new URL(`./fixtures/${name}`, import.meta.url)) };
}

async function openCreateFood(page: Page) {
  await page.goto('/trainer?preview=trainer');
  const athlete = page.getByRole('article', { name: 'Atleta Valeria R.' });
  await athlete.getByText('Seguimiento y herramientas').click();
  await athlete.getByRole('button', { name: 'Nutrición', exact: true }).click();
  const planner = page.getByRole('dialog', { name: 'Plan nutricional de Valeria R.' });
  await planner.getByRole('button', { name: /Agregar alimento/i }).first().click();
  const selector = page.getByRole('dialog', { name: /Agregar alimento a/ });
  await selector.getByRole('button', { name: /Crear/i }).click();
  return selector;
}

test('Crear alimento autocompleta el producto al escanear su código', async ({ page }, testInfo) => {
  const code = '0708470387644';
  const useCamera = testInfo.project.name === 'chromium';
  if (useCamera) await mockBarcodeCamera(page, code);
  await page.route('**/api/food-search?*', route => route.fulfill({ json: { product: {
    code, product_name: 'Bebida de prueba', brands: 'Marca de prueba', nutrition_data_per: '100ml',
    serving_quantity: 200, serving_quantity_unit: 'ml',
    nutriments: { 'energy-kcal_100g': 90, proteins_100g: 0, carbohydrates_100g: 22, fat_100g: 0 },
  } } }));
  await page.route('https://test.supabase.co/rest/v1/alimentos_compartidos*', route => route.fulfill({ json: [] }));
  const selector = await openCreateFood(page);
  await selector.getByRole('button', { name: 'Escanear código de barras' }).click();
  if (useCamera) await selector.getByRole('button', { name: 'Activar cámara' }).click();
  else {
    await selector.getByLabel('Código de barras del empaque').fill(code);
    await selector.getByRole('button', { name: 'Consultar producto' }).click();
  }
  await expect(selector.getByLabel('Nombre del alimento o receta')).toHaveValue(/Bebida de prueba/, { timeout: 15000 });
  await expect(selector.getByLabel('Marca (opcional)')).toHaveValue('Marca de prueba');
  await expect(selector.getByLabel('Cantidad base')).toHaveValue('100');
  await expect(selector.getByLabel('Unidad de medida')).toHaveValue('ml');
  await expect(selector.getByLabel('Tamaño de porción (ml, opcional)')).toHaveValue('200');
  await expect(selector.getByLabel('Calorías')).toHaveValue('90');
  await expect(selector.getByLabel('Proteína (g)')).toHaveValue('0');
  await expect(selector.getByLabel('Carbohidratos (g)')).toHaveValue('22');
  await expect(selector.getByLabel('Grasa (g)')).toHaveValue('0');
});

for (const action of ['Tomar foto', 'Subir imagen']) {
  test(`Crear alimento recorta el JPEG y carga la respuesta de Gemini desde ${action}`, async ({ page }) => {
    test.skip(process.env.VITE_NUTRITION_LABEL_AI !== 'true', 'Requiere habilitar la lectura Gemini en el servidor de pruebas.');
    let requests = 0;
    let views: string[] = [];
    await page.route('**/api/food-label', async route => {
      requests++;
      const request = route.request();
      const { image, secondView, purpose } = request.postDataJSON();
      expect(request.headers().authorization).toBe('Bearer mock-jwt');
      expect(purpose).toBe('personal');
      expect(image).toMatch(/^\/9j\//);
      expect(secondView).toMatch(/^\/9j\//);
      views = [image, secondView];
      await route.fulfill({ json: { autoAccept: false, reading: {
        values: { cantidad_base: '100', unidad: 'gr', calorias: '128', proteina: '10', carbohidratos: '6', grasa: '7' },
        multipleColumns: false,
      } } });
    });
    const selector = await openCreateFood(page);
    const chooser = page.waitForEvent('filechooser');
    const camera = action === 'Tomar foto';
    await selector.getByRole('button', { name: action, exact: true }).click();
    await (await chooser).setFiles(labelPicture(camera ? 'nutrition-label-two-columns.png' : 'nutrition-label.png'));
    await expect(selector.getByLabel('Calorías')).toHaveValue('128', { timeout: 30_000 });
    await expect(selector.getByLabel('Proteína (g)')).toHaveValue('10');
    await expect(selector.getByLabel('Carbohidratos (g)')).toHaveValue('6');
    await expect(selector.getByLabel('Grasa (g)')).toHaveValue('7');
    await expect(selector.getByLabel('Nombre del alimento o receta')).toHaveValue('');
    await expect(selector.getByText(/nombre del alimento/, { exact: false }).last()).toBeVisible();
    expect(requests).toBe(1);
    const sizes = await page.evaluate(payloads => Promise.all(payloads.map(async data => {
      const image = new Image();
      image.src = `data:image/jpeg;base64,${data}`;
      await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    })), views);
    expect(sizes[0]).toEqual(sizes[1]);
    expect(sizes[0][0]).toBeLessThan(camera ? 1100 : 600);
    expect(sizes[0][1]).toBeLessThan(camera ? 1300 : 490);
  });
}

test('Crear alimento conserva en el dispositivo una foto sin tabla reconocible', async ({ page }) => {
  test.skip(process.env.VITE_NUTRITION_LABEL_AI !== 'true', 'Requiere habilitar la lectura Gemini en el servidor de pruebas.');
  const requests: string[] = [];
  await page.route('**/api/food-label', async route => {
    requests.push(route.request().url());
    await route.fulfill({ status: 503 });
  });
  const selector = await openCreateFood(page);
  const whitePng = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.getContext('2d')!.fillStyle = 'white';
    canvas.getContext('2d')!.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL().split(',')[1];
  });
  await selector.getByLabel('Imagen de la tabla nutricional').setInputFiles({
    name: 'sin-tabla.png', mimeType: 'image/png', buffer: Buffer.from(whitePng, 'base64'),
  });
  await expect(selector.getByText(/Encuadra solo la tabla nutricional/)).toBeVisible({ timeout: 30_000 });
  expect(requests).toEqual([]);
});

test('Supermercado lee la tabla localmente y reutiliza la ficha revisada por código', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const useCamera = testInfo.project.name === 'chromium';
  await page.addInitScript(() => localStorage.setItem('e2e:shared-food-labels', '1'));
  if (useCamera) await mockBarcodeCamera(page, barcode);
  await page.route('**/api/food-search?*', route => {
    const query = new URL(route.request().url()).searchParams;
    return route.fulfill({ json: query.has('barcode')
      ? { product: { code: barcode, product_name: 'Butifarra Zenú', product_quantity_unit: 'g' } }
      : { products: [] } });
  });
  const records: Record<string, unknown>[] = [];
  await page.route('https://test.supabase.co/rest/v1/alimentos_compartidos*', async route => {
    if (route.request().method() === 'POST') {
      const row = route.request().postDataJSON();
      records.push(row);
      await route.fulfill({ status: 201, json: row });
    } else {
      await route.fulfill({ json: records });
    }
  });

  await page.goto('/trainer?preview=trainer');
  const athlete = page.getByRole('article', { name: 'Atleta Valeria R.' });
  await athlete.getByText('Seguimiento y herramientas').click();
  await athlete.getByRole('button', { name: 'Nutrición', exact: true }).click();
  const planner = page.getByRole('dialog', { name: 'Plan nutricional de Valeria R.' });
  await expect(planner).toBeVisible({ timeout: 20_000 });
  const add = planner.getByRole('button', { name: /Agregar alimento/i }).first();
  await add.click();
  const selector = page.getByRole('dialog', { name: /Agregar alimento a/ });
  await selector.getByRole('button', { name: /Supermercado/i }).click();
  await selector.getByRole('button', { name: 'Escanear código de barras' }).click();
  if (useCamera) {
    await selector.getByRole('button', { name: 'Activar cámara' }).click();
  } else {
    await selector.getByLabel('Código de barras del empaque').fill(barcode);
    await selector.getByRole('button', { name: 'Consultar producto' }).click();
  }
  await expect(selector.getByRole('heading', { name: 'Butifarra Zenú', exact: true })).toBeInViewport({ timeout: 15000 });
  await expect(selector.getByLabel('Nombre del producto')).toHaveCount(0);
  await selector.getByRole('button', { name: 'Completar desde la etiqueta', exact: true }).click();
  await expect(selector.getByRole('heading', { name: 'Registrar tabla nutricional' })).toBeVisible({ timeout: 15_000 });
  await expect(selector.getByLabel('Nombre del producto')).toHaveValue('Butifarra Zenú');
  const cameraChooser = page.waitForEvent('filechooser');
  await selector.getByRole('button', { name: 'Tomar foto', exact: true }).click();
  await (await cameraChooser).setFiles(labelPicture('nutrition-label.png'));
  await expect(selector.getByLabel('Calorías (kcal)')).toHaveValue('128', { timeout: 28_000 });
  await expect(selector.getByLabel('Cantidad de referencia')).toHaveValue('100');
  await expect(selector.getByLabel('Proteína (g)')).toHaveValue('10');
  await expect(selector.getByLabel('Carbohidratos (g)')).toHaveValue('6');
  await expect(selector.getByLabel('Grasa total (g)')).toHaveValue('7');

  const save = selector.getByRole('button', { name: 'Guardar ficha compartida' });
  const review = selector.getByRole('checkbox', { name: /Revisé los valores/ });
  await expect(save).toBeDisabled();
  await selector.getByLabel('Categoría').selectOption('Carnes y Aves');
  await selector.getByLabel('Tamaño de porción').fill('60');
  await review.check();
  await selector.getByLabel('Grasa total (g)').fill('8');
  await expect(save).toBeDisabled();
  await review.check();
  await save.click();
  await expect(selector.getByText(/Ficha guardada/)).toBeVisible();
  expect(records).toEqual([{ codigo_barras: '07701101361344', nombre: 'Butifarra Zenú', marca: '', grupo: 'Carnes y Aves',
    unidad: 'gr', cantidad_base: 100, cantidad_porcion: 60, calorias: 128, proteina: 10, carbohidratos: 6, grasa: 8 }]);

  await selector.getByRole('button', { name: 'Usar producto' }).click();
  await selector.getByRole('button', { name: /Agregar a/i }).click();
  await expect(planner.locator('.nutrition-editor-body').getByText('Butifarra Zenú', { exact: true })).toBeVisible();
  await add.click();
  await selector.getByRole('button', { name: 'Escanear código de barras' }).click();
  await selector.getByRole('button', { name: 'Consultar producto' }).click();
  await expect(selector.getByRole('button', { name: 'Usar producto' })).toBeVisible();
  await expect(selector.getByLabel('Foto de la tabla nutricional')).toHaveCount(0);
});

test('Un código reconocido conserva sus macros al revisar o guardar y permite añadir la porción del envase', async ({ page }) => {
  const code = '0070847038764';
  const name = 'Monster Energy Mango Loco';
  await page.route('**/api/food-search?*', route => route.fulfill({ json: { product: {
    code, product_name: name, brands: 'Monster', nutrition_data_per: '100ml',
    serving_quantity: 200, serving_quantity_unit: 'ml',
    nutriments: { 'energy-kcal_100g': 90, proteins_100g: 0, carbohydrates_100g: 22, fat_100g: 0 },
  } } }));
  await page.route('https://test.supabase.co/rest/v1/alimentos_compartidos*', route => route.fulfill({ json: [] }));
  await page.route('https://test.supabase.co/rest/v1/alimentos_personalizados*', route => route.fulfill({
    json: route.request().method() === 'POST' ? route.request().postDataJSON() : [],
  }));
  await page.goto('/trainer?preview=trainer');
  const athlete = page.getByRole('article', { name: 'Atleta Valeria R.' });
  await athlete.getByText('Seguimiento y herramientas').click();
  await athlete.getByRole('button', { name: 'Nutrición', exact: true }).click();
  const planner = page.getByRole('dialog', { name: 'Plan nutricional de Valeria R.' });
  const add = planner.getByRole('button', { name: /Agregar alimento/i }).first();
  await add.click();
  const selector = page.getByRole('dialog', { name: /Agregar alimento a/ });
  await selector.getByRole('button', { name: /Supermercado/i }).click();
  await selector.getByRole('button', { name: 'Escanear código de barras' }).click();
  await selector.getByLabel('Código de barras del empaque').fill(code);
  await selector.getByRole('button', { name: 'Consultar producto' }).click();
  await expect(selector.getByText('90 kcal · P 0 g · C 22 g · G 0 g', { exact: true })).toBeVisible();
  await expect(selector.getByText('Porción del envase (200 ml)', { exact: true })).toBeVisible();
  await expect(selector.getByText('180 kcal · P 0 g · C 44 g · G 0 g', { exact: true })).toBeVisible();
  await selector.getByRole('button', { name: 'Fotografiar tabla nutricional', exact: true }).click();
  await expect(selector.getByRole('button', { name: 'Tomar foto', exact: true })).toBeVisible();
  await expect(selector.getByLabel('Nombre del producto')).toHaveValue(name);
  await expect(selector.getByLabel('Código de barras del empaque')).toHaveValue(code);
  await selector.getByRole('button', { name: 'Volver a la ficha', exact: true }).click();
  await selector.getByRole('button', { name: 'Guardar en mi biblioteca' }).click();
  await expect(selector.getByText('Alimento guardado en Mis Alimentos.', { exact: true })).toBeVisible();
  await selector.getByRole('button', { name: 'Porción del envase (200 ml)' }).click();
  await expect(selector.getByLabel('Cantidad a agregar')).toHaveValue('200');
  await selector.getByRole('button', { name: /Agregar a/i }).click();
  await expect(planner.locator('.nutrition-editor-body').getByText(name, { exact: true })).toBeVisible();

  await add.click();
  await selector.getByRole('button', { name: /Supermercado/i }).click();
  await selector.getByRole('textbox', { name: 'Buscar producto en supermercado' }).fill(code);
  await selector.getByRole('button', { name: 'Buscar', exact: true }).click();
  await expect(selector.getByText(name, { exact: true })).toBeVisible();
  await selector.getByRole('button', { name: 'Registrar desde la etiqueta' }).click();
  await expect(selector.getByLabel('Nombre del alimento o receta')).toHaveValue(name);
  await expect(selector.getByLabel('Unidad de medida')).toHaveValue('ml');
  await expect(selector.getByLabel('Cantidad base')).toHaveValue('100');
  await expect(selector.getByLabel('Calorías')).toHaveValue('90');
  await expect(selector.getByLabel('Proteína (g)')).toHaveValue('0');
  await expect(selector.getByLabel('Carbohidratos (g)')).toHaveValue('22');
  await expect(selector.getByLabel('Grasa (g)')).toHaveValue('0');
  await selector.getByRole('button', { name: 'Guardar alimento en mi biblioteca' }).click();
  await expect(selector.getByRole('button', { name: 'Porción del envase (200 ml)' })).toBeVisible();
  await expect(selector.getByText(name, { exact: true })).toHaveCount(1);
});

test('La foto está disponible antes de buscar y permite elegir una columna sin completar datos ausentes', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/trainer?preview=trainer');
  const athlete = page.getByRole('article', { name: 'Atleta Valeria R.' });
  await athlete.getByText('Seguimiento y herramientas').click();
  await athlete.getByRole('button', { name: 'Nutrición', exact: true }).click();
  const planner = page.getByRole('dialog', { name: 'Plan nutricional de Valeria R.' });
  await planner.getByRole('button', { name: /Agregar alimento/i }).first().click();
  const selector = page.getByRole('dialog', { name: /Agregar alimento a/ });
  await selector.getByRole('button', { name: /Supermercado/i }).click();
  await selector.getByRole('button', { name: 'Fotografiar tabla nutricional', exact: true }).click();
  await expect(selector.getByRole('button', { name: 'Tomar foto', exact: true })).toBeVisible();
  await expect(selector.getByRole('button', { name: 'Elegir imagen', exact: true })).toBeVisible();
  await expect(selector.getByLabel('Foto de la tabla nutricional')).toHaveAttribute('capture', 'environment');
  const galleryChooser = page.waitForEvent('filechooser');
  await selector.getByRole('button', { name: 'Elegir imagen', exact: true }).click();
  await (await galleryChooser).setFiles(labelPicture('nutrition-label-two-columns.png'));

  const per100 = selector.getByRole('radio', { name: 'Por 100 ml', exact: true });
  const serving = selector.getByRole('radio', { name: 'Por porción (12 g)', exact: true });
  const calories = selector.getByLabel('Calorías (kcal)');
  const protein = selector.getByLabel('Proteína (g)');
  const carbs = selector.getByLabel('Carbohidratos (g)');
  const review = selector.getByRole('checkbox', { name: /Revisé los valores/ });
  await expect(per100).toBeVisible({ timeout: 47_000 });
  await expect(review).toBeDisabled();
  await expect(calories).toHaveValue('');
  await per100.check();
  await expect(calories).toHaveValue('4');
  await expect(selector.getByRole('status').filter({ hasText: /Revisa proteína en esta columna/ })).toBeVisible();
  await expect(carbs).toHaveValue('1');
  await expect(protein).toHaveValue('');
  await expect(selector.getByLabel('Cantidad de referencia')).toHaveValue('100');
  await expect(selector.getByLabel('Unidad', { exact: false })).toHaveValue('ml');
  await review.check();
  await serving.check();
  await expect(calories).toHaveValue('8');
  await expect(carbs).toHaveValue('2');
  await expect(protein).toHaveValue('');
  await expect(selector.getByLabel('Cantidad de referencia')).toHaveValue('12');
  await expect(selector.getByLabel('Unidad', { exact: false })).toHaveValue('gr');
  await expect(review).not.toBeChecked();
  await expect(selector.getByRole('button', { name: 'Tomar otra foto', exact: true })).toBeVisible();
});

test('Lee los encabezados partidos y distingue los macros del preparado del agua de la mezcla', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/trainer?preview=trainer');
  const athlete = page.getByRole('article', { name: 'Atleta Valeria R.' });
  await athlete.getByText('Seguimiento y herramientas').click();
  await athlete.getByRole('button', { name: 'Nutrición', exact: true }).click();
  const planner = page.getByRole('dialog', { name: 'Plan nutricional de Valeria R.' });
  await planner.getByRole('button', { name: /Agregar alimento/i }).first().click();
  const selector = page.getByRole('dialog', { name: /Agregar alimento a/ });
  await selector.getByRole('button', { name: /Supermercado/i }).click();
  await selector.getByRole('button', { name: 'Fotografiar tabla nutricional', exact: true }).click();

  const chooser = page.waitForEvent('filechooser');
  await selector.getByRole('button', { name: 'Elegir imagen' }).click();
  await (await chooser).setFiles(labelPicture('nutrition-label-prepared.png'));

  const per100 = selector.getByRole('radio', { name: 'Por 100 ml preparados' });
  const serving = selector.getByRole('radio', { name: 'Por porción preparada', exact: true });
  await expect(per100).toBeVisible({ timeout: 47_000 });
  await expect(serving).toBeVisible();
  const expected = [
    [per100, '100', 'ml', '61', '13', '0.9', '0.6'],
    [serving, '', '', '122', '26', '1.8', '1.2'],
  ] as const;
  for (const [column, quantity, unit, calories, protein, carbs, fat] of expected) {
    await column.check();
    await expect(selector.getByLabel('Cantidad de referencia')).toHaveValue(quantity);
    await expect(selector.getByLabel('Unidad')).toHaveValue(unit);
    await expect(selector.getByLabel('Calorías (kcal)')).toHaveValue(calories);
    await expect(selector.getByLabel('Proteína (g)')).toHaveValue(protein);
    await expect(selector.getByLabel('Carbohidratos (g)')).toHaveValue(carbs);
    await expect(selector.getByLabel('Grasa total (g)')).toHaveValue(fat);
  }
  await expect(selector.getByRole('button', { name: 'Guardar ficha compartida' })).toBeDisabled();
});

test('Una celda de proteína tapada conserva la cifra legible de la otra columna', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/trainer?preview=trainer');
  const athlete = page.getByRole('article', { name: 'Atleta Valeria R.' });
  await athlete.getByText('Seguimiento y herramientas').click();
  await athlete.getByRole('button', { name: 'Nutrición', exact: true }).click();
  await page.getByRole('dialog', { name: 'Plan nutricional de Valeria R.' }).getByRole('button', { name: /Agregar alimento/i }).first().click();
  const selector = page.getByRole('dialog', { name: /Agregar alimento a/ });
  await selector.getByRole('button', { name: /Supermercado/i }).click();
  await selector.getByRole('button', { name: 'Fotografiar tabla nutricional' }).click();
  const fixture = labelPicture('nutrition-label-prepared.png');
  const damaged = await page.evaluate(async base64 => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const copy = document.createElement('canvas');
    copy.width = image.width;
    copy.height = image.height;
    const ctx = copy.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    // Cover just the printed 13 g. The 26 g in the serving column is still visible.
    ctx.fillStyle = '#efece7';
    ctx.fillRect(570, 639, 110, 40);
    return copy.toDataURL('image/png').split(',')[1];
  }, fixture.buffer.toString('base64'));
  const chooser = page.waitForEvent('filechooser');
  await selector.getByRole('button', { name: 'Elegir imagen' }).click();
  await (await chooser).setFiles({
    name: 'etiqueta-parcial.png', mimeType: 'image/png', buffer: Buffer.from(damaged, 'base64'),
  });
  const per100 = selector.getByRole('radio', { name: 'Por 100 ml preparados' });
  await expect(per100).toBeVisible({ timeout: 47_000 });
  await per100.check();
  await expect(selector.getByLabel('Proteína (g)')).toHaveValue('');
  await expect(selector.getByLabel('Calorías (kcal)')).toHaveValue('61');
  await selector.getByRole('radio', { name: 'Por porción preparada' }).check();
  await expect(selector.getByLabel('Proteína (g)')).toHaveValue('26');
  await expect(selector.getByLabel('Calorías (kcal)')).toHaveValue('122');
});

test('La preparación guardada se reabre y permite añadir una cuchara desde otra sesión', async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const product = 'Suplemento de prueba';
  const measure = '1 cuchara medidora (33 g)';
  const saved: Record<string, unknown>[] = [];
  async function openSupermarket(session: Page) {
    await session.addInitScript(() => localStorage.setItem('e2e:shared-food-labels', '1'));
    await session.route('https://test.supabase.co/rest/v1/alimentos_compartidos*', async route => {
      if (route.request().method() === 'POST') {
        const row = route.request().postDataJSON();
        saved.push(row);
        await route.fulfill({ status: 201, json: row });
      } else await route.fulfill({ json: saved });
    });
    await session.route('**/api/food-search?*', route => route.fulfill({ json: { product: {
      code: barcode, product_name: product,
      nutriments: { 'energy-kcal_100g': 350, proteins_100g: 60, carbohydrates_100g: 10, fat_100g: 6 },
    } } }));
    await session.goto('/trainer?preview=trainer');
    const athlete = session.getByRole('article', { name: 'Atleta Valeria R.' });
    await athlete.getByText('Seguimiento y herramientas').click();
    await athlete.getByRole('button', { name: 'Nutrición', exact: true }).click();
    const planner = session.getByRole('dialog', { name: 'Plan nutricional de Valeria R.' });
    await planner.getByRole('button', { name: /Agregar alimento/i }).first().click();
    const selector = session.getByRole('dialog', { name: /Agregar alimento a/ });
    await selector.getByRole('button', { name: /Supermercado/i }).click();
    return { selector, planner };
  }

  // The real OCR has its own tests. Supply its prepared column here to exercise publication and reopening.
  const reading = { multipleColumns: true, values: {}, columns: [{ label: measure, values: {
    cantidad_base: '33', unidad: 'gr', calorias: '122', proteina: '26', carbohidratos: '1.8', grasa: '1.2',
    cucharasPorcion: 1,
  } }] };
  await page.route('**/src/lib/foodLabelOcr.ts*', route => route.fulfill({
    contentType: 'application/javascript', body: `export async function recognizeFoodLabel() { return ${JSON.stringify(reading)}; }`,
  }));
  const { selector } = await openSupermarket(page);
  await selector.getByRole('button', { name: 'Fotografiar tabla nutricional' }).click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), selector.getByRole('button', { name: 'Elegir imagen' }).click()]);
  await chooser.setFiles(labelPicture('nutrition-label-prepared.png'));
  await selector.getByRole('radio', { name: measure, exact: true }).check();
  await selector.getByLabel('Código de barras del empaque').fill(barcode);
  await selector.getByLabel('Nombre del producto').fill(product);
  await selector.getByRole('checkbox', { name: /Revisé los valores/ }).check();
  await selector.getByRole('button', { name: 'Guardar ficha compartida' }).click();
  await expect(selector.getByText(measure, { exact: true })).toBeVisible();
  expect(saved).toEqual([expect.objectContaining({ cantidad_base: 33, unidad: 'gr', calorias: 122, proteina: 26,
    carbohidratos: 1.8, grasa: 1.2, porcion_cucharas: 1 })]);
  expect(saved[0]).not.toHaveProperty('porcion_agua_ml');

  const otherSession = await browser.newContext({ baseURL, viewport: page.viewportSize() ?? undefined });
  try {
    const reopened = await openSupermarket(await otherSession.newPage());
    await reopened.selector.getByRole('button', { name: 'Escanear código de barras', exact: true }).click();
    await reopened.selector.getByLabel('Código de barras del empaque').fill(barcode);
    await reopened.selector.getByRole('button', { name: 'Consultar producto' }).click();
    await expect(reopened.selector.getByText(measure, { exact: true })).toBeVisible();
    await expect(reopened.selector.getByText('122 kcal · P 26 g · C 1.8 g · G 1.2 g')).toBeVisible();
    await reopened.selector.getByRole('button', { name: 'Usar producto' }).click();
    const footer = reopened.selector.locator('.food-selector-bottom-bar');
    const quantity = footer.getByLabel('Cantidad a agregar');
    await expect(quantity).toHaveValue('33');
    await quantity.fill('66');
    await expect(footer.getByText('244 kcal', { exact: true })).toBeVisible();
    await footer.getByRole('button', { name: measure, exact: true }).click();
    await expect(quantity).toHaveValue('33');
    for (const text of ['122 kcal', 'P: 26g', 'C: 1.8g', 'G: 1.2g']) await expect(footer.getByText(text, { exact: true })).toBeVisible();
    await footer.getByRole('button', { name: /Agregar a/i }).click();
    await expect(reopened.planner.locator('.nutrition-editor-body').getByText(product, { exact: true })).toBeVisible();
    expect(saved).toHaveLength(1);
  } finally { await otherSession.close(); }
});

test('Vive 100 muestra los macros del envase al escanear aunque el catálogo solo entregue el nombre', async ({ page }, testInfo) => {
  const code = '7702354960315';
  const product = { code, product_name: 'VIVE 100%', product_name_es: 'VIVE 100%', brands: 'Vive 100' };
  const useCamera = testInfo.project.name === 'chromium';
  if (useCamera) await mockBarcodeCamera(page, code);
  await page.route('**/api/food-search?*', route => route.fulfill({ json: { product } }));
  await page.route('https://test.supabase.co/rest/v1/alimentos_compartidos*', route => route.fulfill({ json: [] }));
  await page.goto('/trainer?preview=trainer');
  const athlete = page.getByRole('article', { name: 'Atleta Valeria R.' });
  await athlete.getByText('Seguimiento y herramientas').click();
  await athlete.getByRole('button', { name: 'Nutrición', exact: true }).click();
  const planner = page.getByRole('dialog', { name: 'Plan nutricional de Valeria R.' });
  await planner.getByRole('button', { name: /Agregar alimento/i }).first().click();
  const selector = page.getByRole('dialog', { name: /Agregar alimento a/ });
  await selector.getByRole('button', { name: /Supermercado/i }).click();
  await selector.getByRole('button', { name: 'Escanear código de barras' }).click();
  if (useCamera) {
    await selector.getByRole('button', { name: 'Activar cámara' }).click();
  } else {
    await selector.getByLabel('Código de barras del empaque').fill(code);
    await selector.getByRole('button', { name: 'Consultar producto' }).click();
  }
  await expect(selector.getByRole('heading', { name: product.product_name, exact: true })).toBeInViewport({ timeout: 15_000 });
  await expect(selector.getByText('Etiqueta del envase · Proteína no significativa')).toBeVisible();
  await expect(selector.getByText('Por 100 ml', { exact: true })).toBeVisible();
  await expect(selector.getByText('20 kcal · P 0 g · C 5 g · G 0 g', { exact: true })).toBeVisible();
  await expect(selector.getByText('Porción del envase (240 ml)', { exact: true })).toBeVisible();
  await expect(selector.getByText('48 kcal · P 0 g · C 12 g · G 0 g', { exact: true })).toBeVisible();
  await selector.getByRole('button', { name: 'Usar producto' }).click();
  await selector.getByRole('button', { name: 'Porción del envase (240 ml)' }).click();
  await expect(selector.getByLabel('Cantidad a agregar')).toHaveValue('240');
  await selector.getByRole('button', { name: /Agregar a/i }).click();
  const added = planner.locator('.nutrition-food-item-row').filter({ hasText: product.product_name });
  for (const macro of ['48 kcal', 'P: 0g', 'C: 12g', 'G: 0g']) await expect(added.getByText(macro, { exact: true })).toBeVisible();
});

test('Las etiquetas verificadas funcionan sin respuesta de los catálogos remotos', async ({ page }) => {
  await page.route('**/api/food-search?*', route => route.fulfill({ status: 503, json: {} }));
  await page.route('https://test.supabase.co/rest/v1/alimentos_compartidos*', route => route.fulfill({ status: 503, json: {} }));
  await page.goto('/trainer?preview=trainer');
  const athlete = page.getByRole('article', { name: 'Atleta Valeria R.' });
  await athlete.getByText('Seguimiento y herramientas').click();
  await athlete.getByRole('button', { name: 'Nutrición', exact: true }).click();
  const planner = page.getByRole('dialog', { name: 'Plan nutricional de Valeria R.' });
  await planner.getByRole('button', { name: /Agregar alimento/i }).first().click();
  const selector = page.getByRole('dialog', { name: /Agregar alimento a/ });
  const catalogSearch = selector.getByRole('textbox', { name: 'Buscar por nombre, marca o código de barras' });
  const tosh = selector.getByRole('button', { name: /Barras de cereal Tosh con crema de maní/ });
  await catalogSearch.fill('Tosh crema mani');
  await expect(tosh.getByText('115 kcal', { exact: true })).toBeVisible();
  await catalogSearch.fill('7702007086553');
  await expect(tosh).toBeVisible();
  await tosh.click();
  await expect(selector.getByLabel('Cantidad a agregar')).toHaveValue('1');
  await expect(selector.getByLabel('Medida de la porción')).toHaveValue('u');
  await catalogSearch.fill('natri tortilla');
  await expect(selector.getByRole('button', { name: /Tortilla integral de trigo Natri/ })).toBeVisible();
  await selector.getByRole('button', { name: /Supermercado/i }).click();

  const samples = [
    ['7702129045490', 'Yogur entero de melocotón Colanta (vaso de 150 g)', '127 kcal · P 4.4 g · C 18 g · G 4.1 g'],
    ['7701101359419', 'Lasaña boloñesa de res Zenú (320 g)', '498 kcal · P 32 g · C 48 g · G 20 g'],
    ['7702024086185', 'Galletas Mini Cocosette Nestlé (16 × 25 g)', '124 kcal · P 1 g · C 17 g · G 5.8 g'],
    ['7702001163205', 'Avena original Alpina (botella de 280 g)', '138 kcal · P 4 g · C 22 g · G 3.8 g'],
    ['7700304263141', 'Bebida láctea fermentada de fresa Latti (bolsa de 200 ml)', '123 kcal · P 5 g · C 21 g · G 2.1 g'],
    ['7702007086553', 'Barras de cereal Tosh con crema de maní (6 × 25 g)', '115 kcal · P 5.5 g · C 11 g · G 6.3 g'],
    ['7700304843251', 'Bebida láctea con proteína Natri sabor chocolate (250 ml)', '157 kcal · P 16 g · C 15 g · G 3.7 g'],
    ['7700304070107', 'Tostadas de maíz Natri (70 g)', '101 kcal · P 1.5 g · C 24 g · G 0 g'],
    ['7700304916238', 'Vinagre de sidra de manzana Natri (250 ml)', '0.12 kcal · P 0 g · C 0.03 g · G 0 g'],
    ['7700304863518', 'Té blanco Natri sabor mangostino (200 ml)', '0 kcal · P 0 g · C 0 g · G 0 g'],
    ['7700304345342', 'Arequipe sin azúcar añadida Natri (250 g)', '71 kcal · P 3.3 g · C 17 g · G 2 g'],
    ['7700304963409', 'Endulzante con sucralosa Natri preparado en café (200 ml)', '0 kcal · P 0 g · C 3.2 g · G 0 g'],
  ];
  for (const [code, name, macros] of samples) {
    await selector.getByRole('button', { name: 'Escanear código de barras' }).click();
    await selector.getByLabel('Código de barras del empaque').fill(code);
    await selector.getByRole('button', { name: 'Consultar producto' }).click();
    await expect(selector.getByRole('heading', { name, exact: true })).toBeVisible();
    await expect(selector.getByText(macros, { exact: true })).toBeVisible();
    await expect(selector.getByRole('button', { name: 'Usar producto' })).toBeEnabled();
    await selector.getByRole('button', { name: 'Volver a Supermercado' }).click();
  }

  await selector.getByRole('textbox', { name: 'Buscar producto en supermercado' }).fill('Colanta');
  await selector.getByRole('button', { name: 'Buscar', exact: true }).click();
  await selector.getByText('Leche en polvo entera Colanta (bolsa de 200 g)', { exact: true }).click();
  await expect(selector.getByLabel('Cantidad a agregar')).toHaveValue('25');
  await selector.getByRole('button', { name: /Agregar a/i }).click();
  const row = planner.locator('.nutrition-food-item-row').filter({ hasText: 'Leche en polvo entera Colanta (bolsa de 200 g)' });
  await expect(row.getByText('128 kcal', { exact: true })).toBeVisible();
});

test('Las tostadas Natri se escanean y se guardan por unidades o gramos', async ({ page }, testInfo) => {
  const code = '7700304886708';
  const name = 'Tostadas multicereal Natri (70 g)';
  const usingCamera = testInfo.project.name === 'chromium';
  await page.addInitScript(() => localStorage.setItem('e2e:nutrition-plan-persistence', '1'));
  if (usingCamera) await mockBarcodeCamera(page, code);
  await page.route('**/api/food-search?*', route => route.fulfill({ status: 503, json: {} }));
  let saved: NutritionPlan | undefined;
  await page.route('**/rest/v1/planes_nutricionales*', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: saved ? [saved] : [] });
    const body = route.request().postDataJSON();
    saved = { ...(Array.isArray(body) ? body[0] : body), id: 'c1662186-e1e0-4a08-a63e-f331812132ea' };
    return route.fulfill({ status: 201, json: saved });
  });
  await page.goto('/trainer?preview=trainer');
  const athlete = page.getByRole('article', { name: 'Atleta Valeria R.' });
  await athlete.getByText('Seguimiento y herramientas').click();
  const nutrition = athlete.getByRole('button', { name: 'Nutrición', exact: true });
  await nutrition.click();
  const planner = page.getByRole('dialog', { name: 'Plan nutricional de Valeria R.' });
  await planner.getByRole('button', { name: /Agregar alimento/i }).first().click();
  const selector = page.getByRole('dialog', { name: /Agregar alimento a/ });
  await selector.getByRole('button', { name: /Supermercado/i }).click();
  await selector.getByRole('button', { name: 'Escanear código de barras' }).click();
  if (usingCamera) {
    await selector.getByRole('button', { name: 'Activar cámara' }).click();
  } else {
    await selector.getByLabel('Código de barras del empaque').fill(code);
    await selector.getByRole('button', { name: 'Consultar producto' }).click();
  }
  await expect(selector.getByRole('heading', { name })).toBeVisible();
  await expect(selector.getByText('Porción del envase · 4 unidades (28 g)')).toBeVisible();
  await selector.getByRole('button', { name: 'Usar producto' }).click();

  const footer = selector.locator('.food-selector-bottom-bar');
  const quantity = footer.getByLabel('Cantidad a agregar');
  const measure = footer.getByLabel('Medida de la porción');
  await expect(measure).toHaveValue('u');
  await expect(quantity).toHaveValue('1');
  await expect(footer.getByText('1 unidad (7 g)', { exact: true })).toBeVisible();
  await expect(footer.getByText('27 kcal', { exact: true })).toBeVisible();
  await footer.getByRole('button', { name: '4 unidades', exact: true }).click();
  await expect(footer.getByText('106 kcal', { exact: true })).toBeVisible();
  await quantity.fill('5');
  await expect(footer.getByText('133 kcal', { exact: true })).toBeVisible();
  await measure.selectOption('gr');
  await expect(quantity).toHaveValue('35');
  await quantity.fill('21');
  await measure.selectOption('u');
  await expect(quantity).toHaveValue('3');
  await footer.getByRole('button', { name: /Agregar a/i }).click();

  const row = planner.locator('.nutrition-food-item-row').filter({ hasText: name });
  const savedQuantity = row.getByLabel(`Cantidad de ${name}`);
  const savedMeasure = row.getByLabel(`Medida de ${name}`);
  await expect(savedQuantity).toHaveValue('3');
  await expect(row.getByText('80 kcal', { exact: true })).toBeVisible();
  await planner.getByRole('button', { name: /GUARDAR PLAN/i }).click();
  await expect.poll(() => saved?.datos_plan.days.lunes.meals[0].foods).toEqual(expect.arrayContaining([
    expect.objectContaining({ nombre: name, cantidad: 3, unidad: 'u', cantidadBase: 4, gramosPorUnidad: 7, calorias: 80 }),
  ]));
  await planner.getByRole('button', { name: 'Cerrar plan nutricional' }).click();
  await nutrition.click();
  await expect(savedQuantity).toHaveValue('3');
  await expect(savedMeasure).toHaveValue('u');
  await savedMeasure.selectOption('gr');
  await expect(savedQuantity).toHaveValue('21');
  await expect(row.getByText('80 kcal', { exact: true })).toBeVisible();
});

test('La consulta de una bebida incompleta conserva su identidad y guarda la porción revisada', async ({ page }) => {
  const code = '7701101359433';
  const product = { code, product_name: 'Producto sin tabla', brands: 'Marca de prueba' };
  const shared: Record<string, unknown>[] = [];
  await page.addInitScript(() => localStorage.setItem('e2e:shared-food-labels', '1'));
  await page.route('**/api/food-search?*', route => route.fulfill({ json: { product } }));
  await page.route('https://test.supabase.co/rest/v1/alimentos_compartidos*', route => {
    if (route.request().method() !== 'POST') return route.fulfill({ json: shared });
    const payload = route.request().postDataJSON();
    shared.push(payload);
    return route.fulfill({ status: 201, json: payload });
  });
  // The renderer receives two columns from OCR. A separate real-image check covers recognition.
  const detail = `data:image/png;base64,${labelPicture('nutrition-label-two-columns.png').buffer.toString('base64')}`;
  const columns = [
    { label: 'Por 100 ml', values: { cantidad_base: '100', unidad: 'ml', calorias: '20', carbohidratos: '5', grasa: '0' } },
    { label: 'Por porción', suggestedAmount: 240, servingDetail: detail, values: { calorias: '48', carbohidratos: '12', grasa: '0' } },
  ];
  await page.route('**/src/lib/foodLabelOcr.ts*', route => route.fulfill({
    contentType: 'application/javascript',
    body: `export async function recognizeFoodLabel() { return ${JSON.stringify({ multipleColumns: true, values: {}, columns })}; }`,
  }));
  await page.goto('/trainer?preview=trainer');
  const athlete = page.getByRole('article', { name: 'Atleta Valeria R.' });
  await athlete.getByText('Seguimiento y herramientas').click();
  await athlete.getByRole('button', { name: 'Nutrición', exact: true }).click();
  const planner = page.getByRole('dialog', { name: 'Plan nutricional de Valeria R.' });
  const add = planner.getByRole('button', { name: /Agregar alimento/i }).first();
  const selector = page.getByRole('dialog', { name: /Agregar alimento a/ });
  await add.click();
  await selector.getByRole('button', { name: /Supermercado/i }).click();
  await selector.getByRole('textbox', { name: 'Buscar producto en supermercado' }).fill(code);
  await selector.getByRole('button', { name: 'Buscar', exact: true }).click();
  await expect(selector.getByRole('heading', { name: product.product_name, exact: true })).toBeVisible();
  await expect(selector.getByLabel('Nombre del producto')).toHaveCount(0);
  await selector.getByRole('button', { name: 'Escanear código de barras', exact: true }).click();
  await selector.getByRole('button', { name: 'Consultar producto', exact: true }).click();
  await expect(selector.getByRole('heading', { name: product.product_name, exact: true })).toBeInViewport();
  await expect(selector.getByText('Información nutricional pendiente.')).toBeVisible();
  await expect(selector.getByRole('button', { name: 'Usar producto' })).toHaveCount(0);
  await expect(selector.getByLabel('Nombre del producto')).toHaveCount(0);
  await selector.getByRole('button', { name: 'Completar desde la etiqueta', exact: true }).click();
  await expect(selector.getByLabel('Nombre del producto')).toHaveValue(product.product_name);
  await expect(selector.getByLabel('Marca', { exact: true })).toHaveValue(product.brands);
  await expect(selector.getByRole('combobox', { name: 'Unidad', exact: true })).toHaveValue('');
  await selector.getByRole('button', { name: 'Volver a la ficha' }).click();
  await expect(selector.getByRole('heading', { name: product.product_name, exact: true })).toBeInViewport();
  await selector.getByRole('button', { name: 'Volver a Supermercado' }).click();
  await selector.getByRole('button', { name: 'Borrar búsqueda' }).click();
  await selector.getByRole('button', { name: 'Fotografiar tabla nutricional' }).click();
  await selector.getByLabel('Imagen de la tabla nutricional').setInputFiles(labelPicture('nutrition-label-prepared.png'));

  const portion = selector.getByRole('radio', { name: 'Por porción', exact: true });
  const amount = selector.getByLabel('Cantidad de referencia');
  await portion.check();
  await expect(amount).toHaveValue('');
  await expect(selector.getByRole('img', { name: 'Detalle de la porción impresa' })).toBeVisible();
  await expect(selector.getByLabel('Calorías (kcal)')).toHaveValue('48');
  await expect(selector.getByLabel('Carbohidratos (g)')).toHaveValue('12');
  await expect(selector.getByLabel('Grasa total (g)')).toHaveValue('0');
  await expect(selector.getByLabel('Proteína (g)')).toHaveValue('');
  await selector.getByLabel('Código de barras del empaque').fill(code);
  await selector.getByRole('button', { name: 'Consultar datos del código' }).click();
  await expect(selector.getByLabel('Nombre del producto')).toHaveValue(product.product_name);
  await expect(selector.getByLabel('Marca', { exact: true })).toHaveValue(product.brands);
  await expect(selector.getByLabel('Carbohidratos (g)')).toHaveValue('12');
  await selector.getByRole('button', { name: 'Confirmar 240 ml de la etiqueta' }).click();
  await expect(amount).toHaveValue('240');
  await selector.getByRole('radio', { name: 'Por 100 ml', exact: true }).check();
  await expect(amount).toHaveValue('100');
  await expect(selector.getByLabel('Calorías (kcal)')).toHaveValue('20');
  await expect(selector.getByLabel('Carbohidratos (g)')).toHaveValue('5');
  const save = selector.getByRole('button', { name: 'Guardar ficha compartida' });
  await expect(save).toBeDisabled();
  // Use a reviewer-entered fixture value to test persistence after the missing number is verified.
  await selector.getByLabel('Proteína (g)').fill('0');
  await selector.getByRole('checkbox', { name: /Revisé los valores/ }).check();
  await save.click();
  await expect(selector.getByText('Porción del envase (240 ml)')).toBeVisible();
  expect(shared).toEqual([expect.objectContaining({ codigo_barras: '0' + code, cantidad_base: 100,
    cantidad_porcion: 240, unidad: 'ml', calorias: 20, proteina: 0, carbohidratos: 5, grasa: 0 })]);
  await expect(selector.getByText('48 kcal · P 0 g · C 12 g · G 0 g')).toBeVisible();
  await selector.getByRole('button', { name: 'Volver a Supermercado' }).click();
  await selector.getByRole('button', { name: 'Escanear código de barras' }).click();
  await selector.getByLabel('Código de barras del empaque').fill(code);
  await selector.getByRole('button', { name: 'Consultar producto' }).click();
  await expect(selector.getByText('48 kcal · P 0 g · C 12 g · G 0 g')).toBeVisible();
  await selector.getByRole('button', { name: 'Usar producto' }).click();
  await selector.getByRole('button', { name: 'Porción del envase (240 ml)' }).click();
  await expect(selector.getByLabel('Cantidad a agregar')).toHaveValue('240');
  await selector.getByRole('button', { name: /Agregar a/i }).click();
  const added = planner.locator('.nutrition-food-item-row').filter({ hasText: product.product_name });
  await expect(added.getByText('48 kcal', { exact: true })).toBeVisible();
  await expect(added.getByText('C: 12g', { exact: true })).toBeVisible();
});

test('Completa una foto parcial con las columnas impresas del código identificado', async ({ page }) => {
  const columns = [
    { label: 'Por 100 g', values: { cantidad_base: '100', unidad: 'gr', calorias: '379', carbohidratos: '83', grasa: '1.6' } },
    { label: 'Por porción', values: { calorias: '106', proteina: '2.5', carbohidratos: '23', grasa: '0.5' } },
  ];
  await page.route('**/src/lib/foodLabelOcr.ts*', route => route.fulfill({
    contentType: 'application/javascript',
    body: `export async function recognizeFoodLabel() { return ${JSON.stringify({ multipleColumns: true, values: {}, columns })}; }`,
  }));
  await page.goto('/trainer?preview=trainer');
  const athlete = page.getByRole('article', { name: 'Atleta Valeria R.' });
  await athlete.getByText('Seguimiento y herramientas').click();
  await athlete.getByRole('button', { name: 'Nutrición', exact: true }).click();
  const planner = page.getByRole('dialog', { name: 'Plan nutricional de Valeria R.' });
  await planner.getByRole('button', { name: /Agregar alimento/i }).first().click();
  const selector = page.getByRole('dialog', { name: /Agregar alimento a/i });
  await selector.getByRole('button', { name: /Supermercado/i }).click();
  await selector.getByRole('button', { name: 'Escanear código de barras', exact: true }).click();
  await selector.getByLabel('Código de barras del empaque').fill('7700304886708');
  await selector.getByRole('button', { name: 'Consultar producto', exact: true }).click();
  await expect(selector.getByRole('heading', { name: 'Tostadas multicereal Natri (70 g)' })).toBeVisible();
  await selector.getByRole('button', { name: 'Fotografiar tabla nutricional', exact: true }).click();
  await selector.getByLabel('Imagen de la tabla nutricional').setInputFiles(labelPicture('nutrition-label-two-columns.png'));

  const complete = selector.getByRole('button', { name: 'Completar con la etiqueta verificada', exact: true });
  const amount = selector.getByLabel('Cantidad de referencia');
  const serving = selector.getByLabel('Tamaño de porción');
  const protein = selector.getByLabel('Proteína (g)');
  await selector.getByRole('radio', { name: 'Por 100 g', exact: true }).check();
  await expect(protein).toHaveValue('');
  await complete.click();
  await expect(amount).toHaveValue('100');
  await expect(protein).toHaveValue('8.8');
  await expect(serving).toHaveValue('28');
  await expect(selector.getByRole('status').filter({ hasText: /etiqueta verificada de este código de barras/ })).toBeVisible();

  await selector.getByRole('radio', { name: 'Por porción', exact: true }).check();
  await expect(amount).toHaveValue('');
  await complete.click();
  await expect(amount).toHaveValue('28');
  await expect(protein).toHaveValue('2.5');
  await expect(selector.getByRole('combobox', { name: 'Unidad', exact: true })).toHaveValue('gr');
});

test('Un código con macros completos se puede usar por su base y conserva la porción al guardarla', async ({ page }) => {
  test.setTimeout(90_000);
  const code = '0070847038764';
  const product = { code, product_name: 'Bebida de prueba', nutrition_data_per: '100ml',
    nutriments: { 'energy-kcal_100g': 20, proteins_100g: 0, carbohydrates_100g: 5, fat_100g: 0 } };
  const personal: Record<string, unknown>[] = [];
  let lookups = 0;
  await page.addInitScript(() => {
    localStorage.setItem('e2e:shared-food-labels', '1');
    localStorage.setItem('e2e:personal-food-labels', '1');
  });
  await page.route('**/api/food-search?*', route => {
    lookups++;
    return route.fulfill({ json: { product } });
  });
  await page.route('https://test.supabase.co/rest/v1/alimentos_compartidos*', route => route.fulfill({ json: [] }));
  await page.route('https://test.supabase.co/rest/v1/alimentos_personalizados*', route => {
    if (route.request().method() !== 'POST') return route.fulfill({ json: personal });
    const row = route.request().postDataJSON();
    personal.push(row);
    return route.fulfill({ json: row });
  });
  await page.goto('/trainer?preview=trainer');
  const athlete = page.getByRole('article', { name: 'Atleta Valeria R.' });
  await athlete.getByText('Seguimiento y herramientas').click();
  await athlete.getByRole('button', { name: 'Nutrición', exact: true }).click();
  const planner = page.getByRole('dialog', { name: 'Plan nutricional de Valeria R.' });
  const add = planner.getByRole('button', { name: /Agregar alimento/i }).first();
  const selector = page.getByRole('dialog', { name: /Agregar alimento a/ });
  async function scan() {
    await selector.getByRole('button', { name: /Supermercado/i }).click();
    await selector.getByRole('button', { name: 'Escanear código de barras' }).click();
    await selector.getByLabel('Código de barras del empaque').fill(code);
    await selector.getByRole('button', { name: 'Consultar producto' }).click();
  }
  await add.click();
  await scan();
  await expect(selector.getByText('20 kcal · P 0 g · C 5 g · G 0 g')).toBeVisible();
  await expect(selector.getByLabel('Tamaño de porción')).toHaveCount(0);
  await selector.getByRole('button', { name: 'Usar producto', exact: true }).click();
  await expect(selector.getByLabel('Cantidad a agregar')).toHaveValue('100');
  await selector.getByRole('button', { name: /Agregar a/i }).click();
  await expect(planner.locator('.nutrition-food-item-row').filter({ hasText: product.product_name })).toBeVisible();
  await add.click();
  await scan();
  await selector.getByRole('button', { name: 'Completar porción', exact: true }).click();
  await expect(selector.getByText('Por completar: tamaño de porción.')).toBeVisible();
  await expect(selector.getByLabel('Cantidad de referencia')).toHaveValue('100');
  await expect(selector.getByRole('combobox', { name: 'Unidad', exact: true })).toHaveValue('ml');
  await expect(selector.getByLabel('Calorías (kcal)')).toHaveValue('20');
  await expect(selector.getByLabel('Proteína (g)')).toHaveValue('0');
  await expect(selector.getByLabel('Carbohidratos (g)')).toHaveValue('5');
  await expect(selector.getByLabel('Grasa total (g)')).toHaveValue('0');
  const save = selector.getByRole('button', { name: 'Guardar en mi biblioteca' });
  await selector.getByRole('checkbox', { name: /Revisé los valores/ }).check();
  await expect(save).toBeDisabled();
  await selector.getByLabel('Tamaño de porción').fill('240');
  await selector.getByRole('checkbox', { name: /Revisé los valores/ }).check();
  await save.click();
  await expect(selector.getByText('Alimento guardado en Mis Alimentos.')).toBeVisible({ timeout: 15_000 });
  expect(personal).toEqual([expect.objectContaining({ unidad: 'ml', cantidad_base: 100, cantidad_porcion: 240,
    calorias: 20, proteina: 0, carbohidratos: 5, grasa: 0 })]);
  const beforeScan = lookups;
  await selector.getByRole('button', { name: /^✕$/ }).click();
  await add.click();
  await scan();
  await expect(selector.getByText('Porción del envase (240 ml)')).toBeVisible();
  await expect(selector.getByText('48 kcal · P 0 g · C 12 g · G 0 g')).toBeVisible();
  expect(lookups).toBe(beforeScan);
});
