import { expect, test, type Page } from '@playwright/test';
import type { PlanData } from '../src/types/database.types';

const plannerUrl = '/solo/planner?preview=athlete';

async function seedSoloPlanner(page: Page, plan: PlanData | null) {
  await page.addInitScript(({ plan }) => {
    if (localStorage.getItem('e2e:solo-planner-enabled')) return;
    localStorage.setItem('e2e:solo-planner-enabled', '1');
    localStorage.setItem('pwa_push_prompt_dismissed_test-client-id', 'true');
    if (plan) {
      localStorage.setItem('e2e:solo-planner-plan', JSON.stringify({ id: 'existing-solo-plan', datos_plan: plan }));
    } else {
      localStorage.setItem('e2e:solo-planner-catalog', JSON.stringify([
        { id: 'press-catalog', nombre: 'Press de banca', grupo_muscular: 'chest' },
      ]));
    }
  }, { plan });
}

async function saveAndReopenPlan(page: Page) {
  await page.getByRole('button', { name: 'Guardar Mi Plan', exact: true }).click();
  await page.waitForURL('**/dashboard');
  // WebKit can observe the URL change before the dashboard has rendered.
  await expect(page.getByRole('heading', { name: 'QUICK START — MI PLAN PERSONAL' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Editar plan', exact: true })).toBeVisible();
  await page.goto(plannerUrl);
}

test('abre y actualiza un plan anterior con el catálogo vacío', async ({ page }) => {
  await seedSoloPlanner(page, {
    trainingDays: [{
      id: 'original-day',
      name: 'Torso',
      exercises: [{
        id: 'original-exercise', nombre: 'Press de suelo', grupo_muscular: 'Tríceps',
        variables: { 'peso(kg)': '82.5', gv_reps: '9' },
      }],
    }],
    weekdayMapping: { '1': 0 },
  });
  await page.goto(plannerUrl);

  const names = page.getByPlaceholder('Nombre del ejercicio');
  await expect(names.first()).toHaveValue('Press de suelo');
  expect(await page.evaluate(() => performance.getEntriesByName('solo-catalog-query').length)).toBe(0);
  await expect(page.getByLabel('Grupo muscular').first()).toHaveValue('Tríceps');
  await page.getByTitle('Configurar variables individuales').first().click();
  await expect(page.getByLabel('PESO(KG)', { exact: true })).toHaveValue('82.5');
  await expect(page.getByLabel('REPETICIONES', { exact: true })).toHaveValue('9');
  await page.getByLabel('PESO(KG)', { exact: true }).fill('87.5');

  await saveAndReopenPlan(page);

  await expect(names.first()).toHaveValue('Press de suelo');
  await expect(page.getByLabel('Grupo muscular').first()).toHaveValue('Tríceps');
  await expect(page.getByLabel('Lun', { exact: true })).toHaveValue('0');
  await page.getByTitle('Configurar variables individuales').first().click();
  await expect(page.getByLabel('PESO(KG)', { exact: true })).toHaveValue('87.5');
  await expect(page.getByLabel('REPETICIONES', { exact: true })).toHaveValue('9');
});

test('reabre una plantilla personal y guarda el primer plan en el mismo orden', async ({ page }) => {
  await seedSoloPlanner(page, null);
  await page.goto(plannerUrl);
  const names = page.getByPlaceholder('Nombre del ejercicio');
  await names.first().focus();
  await expect(page.locator('#ejerciciosGlobalesList option')).toHaveCount(1);
  await names.first().fill('Press de banca');
  await expect(page.getByLabel('Grupo muscular').first()).toHaveValue('Pecho');
  await page.getByLabel('Grupo muscular').first().selectOption('Tríceps');
  await names.nth(1).fill('Remo de prueba');
  await page.getByLabel('Grupo muscular').nth(1).selectOption('Espalda');
  await page.getByTitle('Configurar variables individuales').first().click();
  await page.getByLabel('PESO(KG)', { exact: true }).fill('42.5');
  await page.getByLabel('REPETICIONES', { exact: true }).fill('7');

  await page.getByRole('button', { name: /Guardar Plan Actual como Plantilla/i }).click();
  const dialog = page.getByRole('dialog', { name: 'Guardar como Plantilla Personal' });
  await dialog.getByLabel('Nombre de la Plantilla').fill('Torso piloto');
  await dialog.getByRole('button', { name: 'Guardar Plantilla', exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.reload();

  await expect(names.first()).toHaveValue('');
  await page.getByRole('button', { name: /Torso piloto/ }).click();
  await expect(names.first()).toHaveValue('Press de banca');
  await expect(names.nth(1)).toHaveValue('Remo de prueba');
  await saveAndReopenPlan(page);

  await expect(names).toHaveCount(2);
  await expect(names.first()).toHaveValue('Press de banca');
  await expect(names.nth(1)).toHaveValue('Remo de prueba');
  await expect(page.getByLabel('Grupo muscular').first()).toHaveValue('Tríceps');
  await expect(page.getByLabel('Grupo muscular').nth(1)).toHaveValue('Espalda');
  await page.getByTitle('Configurar variables individuales').first().click();
  await expect(page.getByLabel('PESO(KG)', { exact: true })).toHaveValue('42.5');
  await expect(page.getByLabel('REPETICIONES', { exact: true })).toHaveValue('7');
});

test('abre la calculadora bajo demanda y aplica el peso en kg al ejercicio elegido', async ({ page }) => {
  const calculatorRequests: string[] = [];
  page.on('request', request => {
    if (/RMCalculatorModal.*\.(tsx|js)(\?|$)/.test(request.url())) calculatorRequests.push(request.url());
  });

  await seedSoloPlanner(page, null);
  await page.goto(plannerUrl);
  await page.getByTitle('Configurar variables individuales').first().click();
  expect(calculatorRequests).toHaveLength(0);
  await page.getByTitle('Calcular peso basado en 1RM').click();

  const dialog = page.getByRole('dialog', { name: 'CALCULADORA 1RM' });
  await dialog.getByRole('button', { name: 'LBS', exact: true }).click();
  await dialog.getByRole('spinbutton', { name: /PESO LEVANTADO/ }).fill('100');
  await dialog.getByRole('spinbutton', { name: 'REPETICIONES' }).fill('10');
  await dialog.getByLabel('FÓRMULA').selectOption('epley');
  await dialog.getByRole('button', { name: 'Calcular 1RM', exact: true }).click();
  await dialog.getByRole('button', { name: 'Aplicar 100.0 lbs y 10 repeticiones' }).click();

  await expect(dialog).toBeHidden();
  await expect(page.getByLabel('PESO(KG)', { exact: true })).toHaveValue('45.4');
  await expect(page.getByLabel('REPETICIONES', { exact: true })).toHaveValue('10');
  expect(calculatorRequests).toHaveLength(1);
});
