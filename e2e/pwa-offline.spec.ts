import { expect, test } from '@playwright/test';
import type { WorkoutDraft } from '../src/lib/workoutDraft';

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
