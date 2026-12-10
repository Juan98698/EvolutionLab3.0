import { expect, test } from '@playwright/test';
import type { WorkoutDraft } from '../src/lib/workoutDraft';
import type { NutritionPlan } from '../src/types/nutrition.types';

const press = 'Press de banca';
const row = 'Remo con mancuerna';
const draftKey = 'evolution:workout-draft:v1:test-client-id';

test('La PWA reabre una superserie desde el descanso y la serie guardados sin red', async ({ page, context }) => {
  await page.addInitScript(({ press, row }) => {
    localStorage.setItem('pwa_push_prompt_dismissed_test-client-id', 'true');
    localStorage.setItem('e2e:superset-plan', JSON.stringify({
      portada: { userName: 'Juan Perez', startDate: new Date().toISOString().slice(0, 10), planVigenciaPlan: '28' },
      trainingDays: [{
        id: 'day-one', name: 'Fuerza',
        exercises: [press, row].map((nombre, index) => ({
          id: `exercise-${index}`, nombre, grupo_muscular: 'Espalda',
          variables: { 'series de trabajo': '2', repeticiones: '10', peso: '20' },
          block_id: 'block-one', block_rest: 90, transition_rest: 0,
        })),
      }],
    }));
  }, { press, row });

  await page.goto('/dashboard?preview=coached');
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toMatch(/\/sw\.js$/);
  await page.getByRole('button', { name: 'Entrenar ahora', exact: true }).click();
  await page.getByRole('button', { name: 'Empezar Fuerza' }).click();
  await expect(page.getByRole('heading', { name: press, exact: true })).toBeVisible();

  await context.setOffline(true);
  await page.getByRole('textbox', { name: 'Peso serie 1', exact: true }).fill('82.5');
  await page.getByRole('textbox', { name: 'Reps serie 1', exact: true }).fill('8');
  await page.getByRole('button', { name: 'Marcar serie 1 como completada', exact: true }).click();
  await expect(page.getByRole('heading', { name: row, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Marcar serie 1 como completada', exact: true }).click();
  await expect(page.getByText(/Descanso de ronda/)).toBeVisible();
  const rest = await page.evaluate(key => (JSON.parse(localStorage.getItem(key)!) as WorkoutDraft).rest, draftKey);
  expect(rest).toMatchObject({ type: 'round', seconds: 90 });

  // Simulate the auth session being unavailable on cold start, with the workout intact.
  await page.evaluate(() => localStorage.removeItem('pwa_user_profile'));
  await page.close();

  const reopened = await context.newPage();
  const navigation = await reopened.goto('/');
  expect(navigation?.fromServiceWorker()).toBe(true);
  expect(await reopened.evaluate(() => navigator.onLine)).toBe(false);
  const canReachNetwork = await reopened.evaluate(() => fetch('/api/e2e-offline-probe', { cache: 'no-store' }).then(() => true, () => false));
  expect(canReachNetwork).toBe(false);
  await reopened.getByRole('link', { name: 'Continuar entrenamiento', exact: true }).click();
  await expect(reopened.getByRole('heading', { name: press, exact: true })).toBeVisible();
  await expect(reopened.getByRole('list', { name: 'Orden de ejercicios del bloque' }).getByRole('listitem'))
    .toHaveText([new RegExp(press), new RegExp(row)]);
  await expect(reopened.getByRole('group', { name: 'Serie 2', exact: true })).toHaveAttribute('data-next-set', 'true');
  await expect(reopened.getByRole('textbox', { name: 'Peso serie 1', exact: true })).toHaveValue('82.5');
  await expect(reopened.getByRole('textbox', { name: 'Reps serie 1', exact: true })).toHaveValue('8');
  await expect(reopened.getByText(/Descanso de ronda/)).toBeVisible();
  expect(await reopened.evaluate(key => (JSON.parse(localStorage.getItem(key)!) as WorkoutDraft).rest, draftKey)).toEqual(rest);
  await reopened.getByRole('button', { name: 'Marcar serie 2 como completada', exact: true }).click();
  await expect(reopened.getByRole('heading', { name: row, exact: true })).toBeVisible();
});

test('Una dieta pendiente reabre sin red y conserva los cambios de dos dispositivos', async ({ browser, context, page }) => {
  const origin = 'http://127.0.0.1:5186';
  const initial = {
    id: 'diet-1', cliente_id: 'athlete-valeria', entrenador_id: 'test-trainer-id', activo: true, modo: 'semanal',
    nombre: 'Dieta de prueba', target_calorias: 2000, target_proteina_g: 150, target_carbohidratos_g: 200, target_grasa_g: 60,
    updated_at: '2026-12-10T12:00:00.000Z',
    datos_plan: { modo: 'semanal', days: {
      lunes: { id: 'day-mon', diaSemana: 'lunes', nombre: 'Lunes', meals: [
        { id: 'meal-breakfast', nombre: 'Desayuno', horario: '08:00', orden: 1, foods: [] },
        { id: 'meal-lunch', nombre: 'Almuerzo', horario: '12:00', orden: 2, foods: [] },
      ] },
    } },
  } satisfies NutritionPlan;
  let remote: NutritionPlan = initial;
  let version = 0;
  const configure = async (device: typeof context) => {
    await device.addInitScript(() => {
      localStorage.setItem('e2e:nutrition-offline', '1');
      localStorage.setItem('e2e:nutrition-plan-persistence', '1');
    });
    await device.route('**/rest/v1/planes_nutricionales*', async route => {
      const request = route.request();
      if (request.method() === 'GET') return route.fulfill({ json: [remote] });
      expect(request.method()).toBe('PATCH');
      const expected = new URL(request.url()).searchParams.get('updated_at');
      if (expected !== 'eq.' + remote.updated_at) return route.fulfill({ json: [] });
      remote = { ...remote, ...request.postDataJSON(), updated_at: new Date(Date.UTC(2026, 11, 10, 12, 0, ++version)).toISOString() };
      return route.fulfill({ json: [remote] });
    });
  };
  const diet = (device: typeof page) => device.getByRole('dialog', { name: 'Plan nutricional de Valeria R.' });
  const meal = (device: typeof page, index: number) => diet(device).getByTitle('Haz clic para cambiar el nombre de la comida').nth(index);
  const save = (device: typeof page) => diet(device).getByRole('button', { name: /guardar plan/i }).click();
  const open = async (device: typeof page) => {
    await device.goto(origin + '/trainer?preview=trainer');
    const athlete = device.getByRole('article', { name: 'Atleta Valeria R.' });
    await athlete.getByText('Seguimiento y herramientas').click();
    await athlete.getByRole('button', { name: 'Nutrición', exact: true }).click();
    await expect(diet(device).getByText('Sincronizado con la nube', { exact: true })).toBeVisible();
  };

  await configure(context);
  const secondary = await browser.newContext();
  try {
    await configure(secondary);
    const other = await secondary.newPage();
    await open(page);
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toBe(origin + '/sw.js');
    await open(other);

    await context.setOffline(true);
    await meal(page, 0).fill('Desayuno del celular');
    await save(page);
    await expect(diet(page).getByText(/Guardado en este dispositivo · Pendiente/)).toBeVisible();
    await page.close();

    await meal(other, 1).fill('Almuerzo del computador');
    await save(other);
    await expect(diet(other).getByText('Sincronizado con la nube', { exact: true })).toBeVisible();
    expect(remote.datos_plan.days.lunes.meals.map(item => item.nombre)).toEqual(['Desayuno', 'Almuerzo del computador']);

    const reopened = await context.newPage();
    const response = await reopened.goto(origin + '/trainer?preview=trainer');
    expect(response?.fromServiceWorker()).toBe(true);
    expect(await reopened.evaluate(() => navigator.onLine)).toBe(false);
    await reopened.getByRole('button', { name: 'Abrir dieta de Valeria R.' }).click();
    await expect(diet(reopened).getByText(/Guardado en este dispositivo · Pendiente/)).toBeVisible();
    await expect(meal(reopened, 0)).toHaveValue('Desayuno del celular');
    await context.setOffline(false);
    await expect(diet(reopened).getByText('Sincronizado con la nube', { exact: true })).toBeVisible();
    await expect(meal(reopened, 1)).toHaveValue('Almuerzo del computador');
    expect(remote.datos_plan.days.lunes.meals.map(item => item.nombre))
      .toEqual(['Desayuno del celular', 'Almuerzo del computador']);

    await open(other);
    await expect(meal(other, 0)).toHaveValue('Desayuno del celular');
    await context.setOffline(true);
    await meal(reopened, 0).fill('Desayuno local en conflicto');
    await save(reopened);
    await meal(other, 0).fill('Desayuno de la nube en conflicto');
    await save(other);
    await expect(diet(other).getByText('Sincronizado con la nube', { exact: true })).toBeVisible();
    await context.setOffline(false);
    const review = diet(reopened).getByRole('region', { name: 'Revisar cambios de la dieta' });
    await expect(review.getByText('Desayuno local en conflicto', { exact: true })).toBeVisible();
    await expect(review.getByText('Desayuno de la nube en conflicto', { exact: true })).toBeVisible();
    expect(remote.datos_plan.days.lunes.meals[0].nombre).toBe('Desayuno de la nube en conflicto');
    await review.getByRole('radio', { name: /En la nube/ }).check();
    await review.getByRole('button', { name: 'Confirmar y sincronizar' }).click();
    await expect(diet(reopened).getByText('Sincronizado con la nube', { exact: true })).toBeVisible();
    await expect(meal(reopened, 0)).toHaveValue('Desayuno de la nube en conflicto');
    await expect(meal(reopened, 1)).toHaveValue('Almuerzo del computador');
  } finally {
    await secondary.close();
  }
});
