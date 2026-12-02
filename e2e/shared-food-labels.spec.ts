import { expect, test } from '@playwright/test';

const barcode = '7701101361344';

function barcodeBars(code: string) {
  const left = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
  const parity = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
  const invert = (bits: string) => bits.replace(/[01]/g, bit => bit === '0' ? '1' : '0');
  const leading = [...code.slice(1, 7)].map((digit, i) => parity[Number(code[0])][i] === 'L'
    ? left[Number(digit)] : [...invert(left[Number(digit)])].reverse().join('')).join('');
  const trailing = [...code.slice(7)].map(digit => invert(left[Number(digit)])).join('');
  return '101' + leading + '01010' + trailing + '101';
}

test('Supermercado lee la tabla localmente y reutiliza la ficha revisada por código', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const useCamera = testInfo.project.name === 'chromium';
  await page.addInitScript(({ useCamera, bars }) => {
    localStorage.setItem('e2e:shared-food-labels', '1');
    if (!useCamera) return;
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 360;
      const context = canvas.getContext('2d')!;
      const stream = canvas.captureStream(10);
      const track = stream.getVideoTracks()[0];
      const frame = window.setInterval(() => {
        if (track.readyState === 'ended') { window.clearInterval(frame); return; }
        context.fillStyle = 'white';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.fillStyle = 'black';
        [...bars].forEach((bit, i) => { if (bit === '1') context.fillRect(130 + 4 * i, 100, 4, 150); });
      }, 100);
      return stream;
    } });
  }, { useCamera, bars: barcodeBars(barcode) });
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
  await expect(selector.getByRole('heading', { name: 'Registrar tabla nutricional' })).toBeVisible({ timeout: 15_000 });
  await expect(selector.getByLabel('Nombre del producto')).toHaveValue('Butifarra Zenú');
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 920;
    canvas.height = 490;
    const context = canvas.getContext('2d')!;
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = 'black';
    context.font = 'bold 42px Arial';
    ['Por 100 g', 'Energía 128 kcal', 'Proteína 10 g', 'Carbohidratos 6 g', 'Grasa total 7 g'].forEach((line, i) => context.fillText(line, 30, 70 + i * 78));
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await selector.getByLabel('Foto de la tabla nutricional').setInputFiles({ name: 'tabla.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64') });
  await expect(selector.getByLabel('Calorías (kcal)')).toHaveValue('128', { timeout: 28_000 });
  await expect(selector.getByLabel('Cantidad de referencia')).toHaveValue('100');
  await expect(selector.getByLabel('Proteína (g)')).toHaveValue('10');
  await expect(selector.getByLabel('Carbohidratos (g)')).toHaveValue('6');
  await expect(selector.getByLabel('Grasa total (g)')).toHaveValue('7');

  const save = selector.getByRole('button', { name: 'Guardar ficha compartida' });
  const review = selector.getByRole('checkbox', { name: /Revisé los valores/ });
  await expect(save).toBeDisabled();
  await selector.getByLabel('Categoría').selectOption('Carnes y Aves');
  await review.check();
  await selector.getByLabel('Grasa total (g)').fill('8');
  await expect(save).toBeDisabled();
  await review.check();
  await save.click();
  await expect(selector.getByText(/Ficha guardada/)).toBeVisible();
  expect(records).toEqual([{ codigo_barras: '07701101361344', nombre: 'Butifarra Zenú', marca: '', grupo: 'Carnes y Aves',
    unidad: 'gr', cantidad_base: 100, calorias: 128, proteina: 10, carbohidratos: 6, grasa: 8 }]);

  await selector.getByRole('button', { name: 'Usar producto' }).click();
  await selector.getByRole('button', { name: /Agregar a/i }).click();
  await expect(planner.locator('.nutrition-editor-body').getByText('Butifarra Zenú', { exact: true })).toBeVisible();
  await add.click();
  await selector.getByRole('button', { name: 'Escanear código de barras' }).click();
  await selector.getByRole('button', { name: 'Consultar producto' }).click();
  await expect(selector.getByRole('button', { name: 'Usar producto' })).toBeVisible();
  await expect(selector.getByLabel('Foto de la tabla nutricional')).toHaveCount(0);
});
