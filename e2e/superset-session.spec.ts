import { test, expect, type Page } from '@playwright/test';
import type { PlanData } from '../src/types/database.types';

const A = 'Press de banca';
const B = 'Remo con mancuerna';
const C = 'Elevación lateral';

async function seedPlan(page: Page, prelinked: boolean) {
  await page.addInitScript(({ names, prelinked }) => {
    localStorage.setItem('pwa_push_prompt_dismissed_test-client-id', 'true');
    localStorage.setItem('evolution_guided_plan_v1_test-trainer-id', 'true');
    if (localStorage.getItem('e2e:superset-plan')) return;
    localStorage.setItem('e2e:superset-plan', JSON.stringify({
      portada: { userName: 'Juan Perez', userGoal: 'Fuerza', startDate: new Date().toISOString().slice(0, 10), planVigenciaPlan: '28' },
      trainingDays: [{
        id: 'day-one', name: 'Fuerza',
        exercises: names.map((nombre, index) => ({
          id: `station-${index}`, nombre, grupo_muscular: 'Espalda',
          variables: { 'series de aproximacion': '1', 'series de trabajo': '2', repeticiones: '10', peso: '20', descanso: '60' },
          ...(prelinked && index > 0 ? { block_id: 'previous-block', block_rest: 30, transition_rest: 0 } : {}),
        })),
      }],
    }));
  }, { names: [A, C, B], prelinked });
}

async function openWorkout(page: Page) {
  await page.goto('/dashboard?preview=coached');
  await page.getByRole('button', { name: 'Entrenar ahora', exact: true }).click();
  await expect(page.getByRole('heading', { name: '¿Qué entrenas hoy?' })).toBeVisible({ timeout: 15000 });
}

function sequence(page: Page) {
  return page.getByRole('list', { name: 'Orden de ejercicios del bloque' });
}

async function completeSet(page: Page, set: number, next: string) {
  await page.getByRole('button', { name: `Marcar serie ${set} como completada`, exact: true }).click();
  const heading = page.getByRole('heading', { name: next, exact: true });
  await expect(heading).toBeInViewport({ ratio: 1 });
  await expect(heading).toBeFocused();
}

test('Atleta: confirma los miembros elegidos y alterna al completar cada serie', async ({ page }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 320, height: 568 });
  await seedPlan(page, true);
  await openWorkout(page);
  await page.getByRole('button', { name: 'Empezar Fuerza' }).click();
  await page.getByRole('button', { name: 'Entrenar en Súper Serie', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: /Entrenar en Súper Serie/ });
  await dialog.getByRole('checkbox', { name: new RegExp(B) }).check();
  await expect(dialog.getByRole('list', { name: 'Orden de ejercicios del bloque' }).getByRole('listitem')).toHaveText([A, B]);
  await dialog.getByRole('button', { name: /Encadenar 2 Ejercicios/ }).click();
  await expect(dialog).toBeHidden();
  await expect(sequence(page).getByRole('listitem')).toHaveCount(2);
  await expect(sequence(page).getByRole('listitem').filter({ hasText: A })).toHaveAttribute('aria-current', 'step');
  await expect(page.getByText(`Siguiente: ${B}`, { exact: true })).toBeVisible();
  await completeSet(page, 1, B);
  await expect(sequence(page).getByRole('listitem').filter({ hasText: B })).toHaveAttribute('aria-current', 'step');
  await completeSet(page, 1, A);
  await completeSet(page, 2, B);
  await completeSet(page, 2, C);
});

test('Entrenador: un bloque guardado sobrevive a la reapertura y lo ejecuta el atleta', async ({ page }) => {
  test.setTimeout(90000);
  await seedPlan(page, false);
  const planner = '/trainer/plan/test-client-id?preview=trainer';
  await page.goto(planner);
  await page.locator('[data-exercise-id="station-0"]').getByRole('button', { name: /Súper Serie \/ Circuito/ }).click();
  await page.getByRole('button', { name: new RegExp(B) }).click();
  await expect(sequence(page).getByRole('listitem')).toHaveText([new RegExp(A), new RegExp(B)]);
  const roundRest = page.getByRole('spinbutton', { name: /Descanso ronda/i });
  const transitionRest = page.getByRole('spinbutton', { name: /Transición/i });
  await roundRest.fill('47');
  await transitionRest.fill('9');
  await page.locator('.btn-save-mobile').click();
  await expect(page.getByText(/Plan guardado con éxito/)).toBeVisible();
  const savedExercises = await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('e2e:superset-plan') || '{}') as PlanData;
    return saved.trainingDays?.[0].exercises || [];
  });
  expect(savedExercises.map(exercise => exercise.nombre)).toEqual([A, B, C]);
  expect(savedExercises[0].block_id).toBeTruthy();
  expect(savedExercises.slice(0, 2)).toMatchObject([
    { block_id: savedExercises[0].block_id, block_rest: 47, transition_rest: 9 },
    { block_id: savedExercises[0].block_id, block_rest: 47, transition_rest: 9 },
  ]);
  expect(savedExercises[2].block_id).toBeUndefined();
  await page.reload();
  await expect(sequence(page).getByRole('listitem')).toHaveText([new RegExp(A), new RegExp(B)]);
  await expect(roundRest).toHaveValue('47');
  await expect(transitionRest).toHaveValue('9');
  await page.locator('.btn-save-mobile').click();
  await expect(page.getByText(/Plan guardado con éxito/)).toBeVisible();
  await openWorkout(page);
  await expect(sequence(page).getByRole('listitem')).toHaveText([new RegExp(A), new RegExp(B)]);
  await page.getByRole('button', { name: 'Empezar Fuerza' }).click();
  await completeSet(page, 1, B);
  await completeSet(page, 1, A);
});

test('Entrenador: edita un día y un ejercicio y conserva ambos al reabrir el plan', async ({ page }) => {
  await seedPlan(page, false);
  await page.goto('/trainer/plan/test-client-id?preview=trainer');
  await page.getByRole('button', { name: /Añadir Nuevo Día/i }).click({ timeout: 20000 });
  await page.locator('.day-name-input').fill('Técnica QA');
  await page.getByRole('textbox', { name: 'Nombre del ejercicio 1' }).fill('Sentadilla QA');
  await page.getByRole('button', { name: /Añadir ejercicio/i }).click();
  await page.getByRole('textbox', { name: 'Nombre del ejercicio 2' }).fill('Remo QA');
  await page.locator('.btn-save-mobile').click();
  await expect(page.getByText(/Plan guardado con éxito/)).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Técnica QA', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Nombre del ejercicio 1' })).toHaveValue('Sentadilla QA');
  await expect(page.getByRole('textbox', { name: 'Nombre del ejercicio 2' })).toHaveValue('Remo QA');
});

test('Entrenador: el radar de volumen se carga al pulsar Ver Simetría', async ({ page }) => {
  const requests = new Set<string>();
  page.on('request', request => requests.add(new URL(request.url()).pathname));
  await seedPlan(page, false);
  await page.goto('/trainer/plan/test-client-id?preview=trainer');
  const open = page.getByRole('button', { name: /Ver Simetría/i });
  await expect(open).toBeVisible({ timeout: 20000 });
  const chartRequested = () => [...requests].some(path => /PlanDayVolumeChart/.test(path));
  expect(chartRequested()).toBe(false);
  await open.click();
  await expect(page.getByText('DISTRIBUCIÓN DE VOLUMEN POR GRUPO MUSCULAR')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.day-card canvas')).toBeVisible();
  await expect(page.getByText(/Basado en 6 series de trabajo/)).toBeVisible();
  expect(chartRequested()).toBe(true);
  await page.getByRole('button', { name: /Ocultar Simetría/i }).click();
  await expect(page.locator('.day-card canvas')).toHaveCount(0);
});

test('El atleta puede pausar sin conexión y retomar la misma serie de una superserie', async ({ page }) => {
  test.setTimeout(90000);
  await page.addLocatorHandler(page.getByRole('dialog', { name: 'Primera Sesión' }), async dialog => {
    await dialog.getByRole('button', { name: /A SEGUIR ASÍ/ }).click();
  });
  await seedPlan(page, false);
  await openWorkout(page);
  await page.getByRole('button', { name: 'Empezar Fuerza' }).click();
  await page.getByRole('button', { name: 'Entrenar en Súper Serie', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: /Entrenar en Súper Serie/ });
  await dialog.getByRole('checkbox', { name: new RegExp(B) }).check();
  await dialog.getByRole('button', { name: /Encadenar 2 Ejercicios/ }).click();

  // Keep the development server reachable, but run the app in offline mode.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    window.dispatchEvent(new Event('offline'));
  });
  await page.getByRole('textbox', { name: 'Peso serie 1', exact: true }).fill('82.5');
  await page.getByRole('textbox', { name: 'Reps serie 1', exact: true }).fill('8');
  await completeSet(page, 1, B);
  await completeSet(page, 1, A);
  await page.getByRole('textbox', { name: 'Peso serie 2', exact: true }).fill('85');
  await page.getByRole('textbox', { name: 'Reps serie 2', exact: true }).fill('7');

  await page.getByRole('button', { name: 'Salir de la sesión' }).click();
  await page.getByRole('dialog', { name: '¿Salir de la sesión?' }).getByRole('button', { name: 'Salir', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Continuar entrenamiento' })).toBeVisible({ timeout: 15000 });
  await page.goto('/dashboard?preview=coached');
  await page.getByRole('link', { name: 'Continuar entrenamiento' }).click();

  await expect(page.getByRole('heading', { name: A, exact: true })).toBeVisible();
  await expect(sequence(page).getByRole('listitem')).toHaveText([new RegExp(A), new RegExp(B)]);
  await expect(page.getByRole('group', { name: 'Serie 2', exact: true })).toHaveAttribute('data-next-set', 'true');
  await expect(page.getByRole('textbox', { name: 'Peso serie 1', exact: true })).toHaveValue('82.5');
  await expect(page.getByRole('textbox', { name: 'Reps serie 1', exact: true })).toHaveValue('8');
  await expect(page.getByRole('textbox', { name: 'Peso serie 2', exact: true })).toHaveValue('85');
  await expect(page.getByRole('textbox', { name: 'Reps serie 2', exact: true })).toHaveValue('7');
  await expect(page.getByRole('button', { name: 'Desmarcar serie 1' })).toBeVisible();
  await completeSet(page, 2, B);
  await completeSet(page, 2, C);

  await page.getByRole('button', { name: 'Salir de la sesión' }).click();
  await page.getByRole('button', { name: 'Descartar entrenamiento' }).click();
  await page.getByRole('dialog', { name: '¿Descartar el entrenamiento?' }).getByRole('button', { name: 'Descartar', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Continuar entrenamiento' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Entrenar ahora', exact: true })).toBeVisible();
});
