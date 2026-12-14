import { expect, test } from '@playwright/test';

test('El panel abre nutrición solo cuando el atleta la solicita', async ({ page }) => {
  const loadedModules = new Set<string>();
  page.on('request', request => loadedModules.add(new URL(request.url()).pathname));
  await page.goto('/dashboard?preview=coached', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('button', { name: 'Entrenar ahora', exact: true })).toBeVisible({ timeout: 20000 });

  const nutrition = page.getByRole('region', { name: 'Plan nutricional', exact: true });
  const openNutrition = nutrition.getByRole('button', { name: 'Ver nutrición', exact: true });
  await expect(openNutrition).toBeVisible();
  expect([...loadedModules].some(path => /AthleteNutritionCard|NutritionReportPDF|nutritionEngine/.test(path))).toBe(false);

  // Activate the focused button without relying on WebKit scrolling it into pointer range.
  await openNutrition.press('Enter');
  await expect(openNutrition).toHaveCount(0);
  await expect(nutrition.getByText(/Aún no tienes un plan alimenticio activo/)).toBeVisible({ timeout: 15000 });
  expect([...loadedModules].some(path => /AthleteNutritionCard/.test(path))).toBe(true);
  expect([...loadedModules].some(path => /NutritionReportPDF|nutritionPdf/.test(path))).toBe(false);
});
