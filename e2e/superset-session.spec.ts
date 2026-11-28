import { test, expect, type Page } from '@playwright/test';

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
  await page.locator('.btn-save-mobile').click();
  await expect(page.getByText(/Plan guardado con éxito/)).toBeVisible();
  await page.reload();
  await expect(sequence(page).getByRole('listitem')).toHaveText([new RegExp(A), new RegExp(B)]);
  await page.locator('.btn-save-mobile').click();
  await expect(page.getByText(/Plan guardado con éxito/)).toBeVisible();
  await openWorkout(page);
  await expect(sequence(page).getByRole('listitem')).toHaveText([new RegExp(A), new RegExp(B)]);
  await page.getByRole('button', { name: 'Empezar Fuerza' }).click();
  await completeSet(page, 1, B);
  await completeSet(page, 1, A);
});
