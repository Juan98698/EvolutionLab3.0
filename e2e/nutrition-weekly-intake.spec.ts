import { expect, test } from '@playwright/test';
import { intakePortion, intakeSlot, scaleIntake, type IntakeRecord } from '../src/lib/nutritionIntake';
import type { MealFoodItem } from '../src/types/nutrition.types';

test('El entrenador distingue alimentos planeados, sustituciones, consumo cero y falta de registro', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-16T15:00:00Z'));
  await page.addInitScript(() => {
    localStorage.setItem('e2e:nutrition-plan-persistence', '1');
    localStorage.setItem('e2e:nutrition-intake', '1');
  });
  const athleteId = 'athlete-valeria';
  const toast: MealFoodItem = { id: 'food', foodId: 'toast', nombre: 'Tostadas integrales multicereal', grupo: 'Cereales y Tubérculos',
    cantidad: 4, cantidadBase: 4, unidad: 'u', calorias: 120, proteina: 4, carbohidratos: 22, grasa: 2 };
  const banana: MealFoodItem = { ...toast, id: 'fruit', foodId: 'banana', nombre: 'Banano', grupo: 'Frutas',
    cantidad: 1, cantidadBase: 1, calorias: 90, proteina: 1, carbohidratos: 22, grasa: 0 };
  const planeado = intakePortion(toast);
  const reemplazo = { ...planeado, nombre: 'Galletas integrales de avena', foodId: 'cracker', calorias: 100 };
  const row = (fecha: string, referencia: typeof planeado, amount: number): IntakeRecord => ({
    cliente_id: athleteId, fecha, clave: intakeSlot('meal', toast.id),
    modificado_at: fecha + 'T16:00:00Z', operacion: 'fixture',
    datos: { comida: 'Desayuno', planeado, referencia, consumido: scaleIntake(referencia, amount) },
  });
  const records = [row('2026-12-14', reemplazo, 2), row('2026-12-16', planeado, 0)];
  const plan = { id: 'plan', activo: true, cliente_id: athleteId, modo: 'diario_unico', updated_at: '2026-12-14T12:00:00Z',
    datos_plan: { days: { todos: { meals: [{ id: 'meal', nombre: 'Desayuno', orden: 1, foods: [toast, banana] }] } } } };
  await page.route('**/rest/v1/planes_nutricionales*', route => route.fulfill({ json: [plan] }));
  await page.route('**/rest/v1/registros_consumo_nutricional*', route => {
    const range = new URL(route.request().url()).searchParams.getAll('fecha');
    const [from, to] = range.map(value => value.slice(4));
    return route.fulfill({ json: records.filter(row => row.fecha >= from && row.fecha <= to) });
  });
  const viewport = page.viewportSize();
  if (viewport && viewport.width < 768) await page.setViewportSize({ width: 320, height: 640 });

  await page.goto('/trainer?preview=trainer');
  const athlete = page.getByRole('article', { name: 'Atleta Valeria R.', exact: true });
  await athlete.getByText('Seguimiento y herramientas', { exact: true }).click();
  await athlete.getByRole('button', { name: 'Consumo semanal', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Consumo semanal', exact: true });
  const monday = dialog.getByRole('region', { name: /lunes, 14/i });
  await expect(monday.getByRole('group', { name: 'Planeado' })).toContainText('210 kcal');
  await expect(monday.getByRole('group', { name: 'Registrado' })).toContainText('50 kcal');
  await expect(monday.getByText('1 sustitución registrada')).toBeVisible();
  await monday.getByText('Detalle por alimento', { exact: true }).click();
  await expect(monday.getByText('Planeado · 4 u · Tostadas integrales multicereal')).toBeVisible();
  await expect(monday.getByText('Sustitución · Galletas integrales de avena')).toBeVisible();
  await expect(monday.getByText('Registrado · 2 u · Galletas integrales de avena')).toBeVisible();

  const tuesday = dialog.getByRole('region', { name: /martes, 15/i });
  const absent = tuesday.getByRole('group', { name: 'Registrado' });
  await expect(tuesday.getByRole('group', { name: 'Planeado' })).toContainText('210 kcal');
  await expect(absent.getByText('Sin registro', { exact: true })).toBeVisible();
  await expect(absent).not.toContainText('0 kcal');
  await expect(absent.getByText('2 porciones sin registro')).toBeVisible();

  const wednesday = dialog.getByRole('region', { name: /miércoles, 16/i });
  const zero = wednesday.getByRole('group', { name: 'Registrado' });
  await expect(zero).toContainText('0 kcal');
  await expect(zero.getByText('Consumo cero registrado')).toBeVisible();
  await expect(zero.getByText('1 porción sin registro')).toBeVisible();
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);

  await dialog.getByRole('button', { name: 'Semana anterior' }).click();
  await expect(dialog.getByRole('region', { name: /lunes, 7/i }).getByText('Plan del día no disponible')).toBeVisible();
  await expect(dialog.getByRole('region', { name: /lunes, 14/i })).toHaveCount(0);
});
