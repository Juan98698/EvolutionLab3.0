import { test, expect, type Page } from '@playwright/test';

async function expectReadableFields(page: Page) {
  const fields = await page.locator('.active-session-input').evaluateAll(inputs => inputs.map(node => {
    const input = node as HTMLInputElement;
    const style = getComputedStyle(input);
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d')!;
    context.font = style.font;
    const rect = input.getBoundingClientRect();
    return { label: input.getAttribute('aria-label'), width: rect.width, height: rect.height,
      available: input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
      text: context.measureText(input.value || input.placeholder).width, fontSize: parseFloat(style.fontSize) };
  }));
  for (const field of fields) {
    expect(field.available, `${field.label}: el valor debe caber completo`).toBeGreaterThanOrEqual(field.text + 2);
    expect(field.height).toBeGreaterThanOrEqual(44);
    expect(field.fontSize).toBeGreaterThanOrEqual(16);
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  const controls = await page.locator('.active-session-adjust, .active-session-check-btn, .active-session-unit-toggle button').evaluateAll(nodes => nodes.map(node => {
    const rect = node.getBoundingClientRect(); return { width: rect.width, height: rect.height };
  }));
  for (const control of controls) { expect(control.width).toBeGreaterThanOrEqual(44); expect(control.height).toBeGreaterThanOrEqual(44); }
}

for (const width of [320, 390, 480, 1280]) {
  test(`Modo inmersivo: pesos completos, unidades y salida a ${width}px`, async ({ page }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/dashboard?preview=athlete');
    await expect(page.locator('#start-session-btn')).toBeVisible({ timeout: 15000 });
    await page.evaluate(() => {
      localStorage.setItem('pwa_client_plan', JSON.stringify({
        id: 'test-plan-id', trainingDays: [{ name: 'Fuerza', exercises: [{ id: 'weight-layout-test', nombre: 'Press plano en máquina hammer', grupo_muscular: 'Pecho', variables: { 'series de trabajo': '5', repeticiones: '10', peso: '82.5', descanso: '90', rir: '1' } }] }],
      }));
      localStorage.setItem('active_session_weight_unit', 'kg');
    });
    await page.goto('/session/active/0?preview=athlete');
    await expect(page.getByRole('textbox', { name: 'Peso serie 1', exact: true })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('heading', { name: 'Press plano en máquina hammer' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Menú', exact: true })).toBeHidden();
    await expect(page.locator('.active-session-series-row')).toHaveCount(5);
    const weight = page.getByRole('textbox', { name: 'Peso serie 1', exact: true });
    await expectReadableFields(page);
    await weight.fill('82,5');
    await expect(weight).toHaveValue('82.5');
    await page.getByRole('button', { name: 'Aumentar peso serie 1', exact: true }).click();
    await expect(weight).toHaveValue('85');
    await weight.fill('1234.5');
    await page.getByRole('textbox', { name: 'Reps serie 1', exact: true }).fill('100');
    await expectReadableFields(page);
    await page.getByRole('button', { name: 'Seleccionar Libras' }).click();
    await expect(weight).toHaveValue('2721.6');
    await expectReadableFields(page);
    await page.getByRole('button', { name: 'Marcar serie 1 como completada', exact: true }).click();
    await expect(weight).toBeDisabled();
    await expectReadableFields(page);
    await page.getByRole('button', { name: 'Salir de la sesión', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '¿Salir de la sesión?' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Continuar', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await page.getByRole('button', { name: 'Salir de la sesión', exact: true }).click();
    await dialog.getByRole('button', { name: 'Salir', exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.locator('.studio-athlete-toolbar')).toBeVisible({ timeout: 15000 });
    if (width <= 900) await expect(page.getByRole('button', { name: 'Menú', exact: true })).toBeVisible();
  });
}
