import { expect, test } from '@playwright/test';
import type { PlanData } from '../src/types/database.types';

test('El robot muestra el cálculo sobre la tarjeta actual sin desplazar el entrenamiento', async ({ page, hasTouch }) => {
  await page.addInitScript(() => {
    localStorage.setItem('pwa_push_prompt_dismissed_test-client-id', 'true');
    localStorage.setItem('e2e:superset-plan', JSON.stringify({
      portada: { userName: 'Atleta de prueba', startDate: new Date().toISOString().slice(0, 10) },
      globalVariables: [
        { id: 'repeticiones', label: 'Repeticiones', type: 'text', defaultValue: '10' },
        { id: 'peso', label: 'Peso (kg)', type: 'text', defaultValue: '0' },
      ],
      trainingDays: [{
        id: 'reasoning-day', name: 'Upper 1',
        exercises: ['Press de banca', 'Remo con mancuerna', 'Jalón al pecho', 'Elevación lateral', 'Curl con barra']
          .map((nombre, index) => ({
            id: `reasoning-exercise-${index}`, nombre, grupo_muscular: index === 0 ? 'Pecho' : 'Espalda',
            variables: { repeticiones: index === 0 ? '🤖 10-12' : '10', peso: index === 0 ? '🤖 82.5 kg' : '20 kg' },
            progression_notes: index === 0 ? 'Completa las series con buena técnica y una repetición en reserva.' : undefined,
          })),
      }],
    } satisfies PlanData));
  });

  await page.goto('/dashboard?preview=coached');
  const triggers = page.getByTitle('Toca para ver el motivo del ajuste y tu objetivo');
  const calibratedFields = [
    { trigger: triggers.filter({ hasText: '82.5 kg' }), title: /(?:Progresiva de Carga|Automático de Carga)/i, value: '82.5 kg' },
    { trigger: triggers.filter({ hasText: '10 (10-12)' }), title: /Automático de Repeticiones/i, value: '10 reps' },
  ];

  // Bring the lazy-rendered exercise list into view before positioning the trigger.
  await page.locator('#workoutCardSection').evaluate(section => section.scrollIntoView());
  // Allow subpixel rounding in the browser's viewport intersection.
  const viewport = { ratio: 0.99 };
  for (const { trigger, title, value } of calibratedFields) {
    await trigger.evaluate(button => button.scrollIntoView({ block: 'center' }));
    // Finish Playwright's actionability checks, including its automatic scroll,
    // before recording where the athlete tapped.
    await trigger.click({ trial: true });
    await expect(trigger).toBeInViewport(viewport);
    const target = await trigger.boundingBox();
    if (!target) throw new Error('El botón de calibración debe estar visible');
    const scrollPosition = await page.evaluate(() => window.scrollY);
    expect(scrollPosition).toBeGreaterThan(0);

    const x = target.x + target.width / 2;
    const y = target.y + target.height / 2;
    if (hasTouch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);

    const expectSameScroll = () => expect.poll(async () => {
      const currentPosition = await page.evaluate(() => window.scrollY);
      return Math.abs(currentPosition - scrollPosition);
    }).toBeLessThanOrEqual(1);

    const dialog = page.getByRole('dialog', { name: title });
    const close = dialog.getByRole('button', { name: 'Cerrar panel de razonamiento' });
    await expect(dialog.getByText(value, { exact: true })).toBeInViewport(viewport);
    await expect(close).toBeInViewport(viewport);
    await expect(close).toBeFocused();
    await expectSameScroll();

    const formula = dialog.getByRole('button', { name: 'Ver cálculo matemático y fórmula' });
    await formula.click();
    await expect(dialog.getByRole('button', { name: 'Ocultar cálculo matemático' })).toBeVisible();
    await expectSameScroll();

    if (hasTouch) await close.tap();
    else await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeInViewport(viewport);
    await expectSameScroll();
  }
});

test('La carga vigente se usa al entrenar y al retomar una superserie sin conexión', async ({ page }) => {
  const press = 'Press plano en máquina hammer';
  const row = 'Remo con mancuerna';
  await page.addLocatorHandler(page.getByRole('dialog', { name: 'Primera Sesión' }), async dialog => {
    await dialog.getByRole('button', { name: /A SEGUIR ASÍ/ }).click();
  });
  await page.addInitScript(({ press, row }) => {
    const today = new Date().toISOString().slice(0, 10);
    localStorage.setItem('pwa_push_prompt_dismissed_test-client-id', 'true');
    localStorage.setItem('active_session_weight_unit', 'kg');
    localStorage.setItem('e2e:superset-plan', JSON.stringify({
      portada: { userName: 'Atleta de prueba', startDate: today },
      periodizationConfig: { enabled: true, objetivo: 'hipertrofia', nivel_atleta: 'intermedio', fecha_evaluacion: today, marcas_1rm: { [press.toLowerCase()]: 112.6 } },
      trainingDays: [{ id: 'upper', name: 'Upper 1', exercises: [
        { id: 'press', nombre: press, grupo_muscular: 'Pecho', block_id: 'pair', block_rest: 90, transition_rest: 20,
          variables: { 'series de trabajo': '2', repeticiones: '10-12', rir: '1', peso: '🤖 80 kg' },
          progression_notes: '🤖 Peso ajustado a 80 kg según tu 1RM actualizado (112.6 kg). | Buena recuperación y estímulo moderado.' },
        { id: 'row', nombre: row, grupo_muscular: 'Espalda', block_id: 'pair', block_rest: 90, transition_rest: 20,
          variables: { 'series de trabajo': '2', repeticiones: '10', peso: '20' } },
      ] }],
    } satisfies PlanData));
  }, { press, row });
  await page.goto('/dashboard?preview=coached');
  const card = page.locator('[data-exercise-id="press"].exercise-card');
  await page.locator('#workoutCardSection').evaluate(section => section.scrollIntoView());
  await card.getByRole('button', { name: /82\.5 kg/ }).press('Enter');
  const robot = page.getByRole('dialog', { name: 'Ajuste Automático de Carga' });
  await expect(robot.getByText('82.5 kg', { exact: true })).toBeVisible();
  await expect(robot).not.toContainText('80 kg');
  await page.keyboard.press('Escape');
  await expect(card).not.toContainText('80 kg');
  await expect(card).toContainText('Buena recuperación y estímulo moderado.');

  // Model offline app behavior while keeping the CI development server reachable.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    window.dispatchEvent(new Event('offline'));
  });
  await page.getByRole('button', { name: 'Entrenar ahora', exact: true }).click();
  await page.getByRole('button', { name: 'Empezar Upper 1', exact: true }).click();
  const weight = (set: number) => page.getByRole('textbox', { name: `Peso serie ${set}`, exact: true });
  const complete = (set: number) => page.getByRole('button', { name: `Marcar serie ${set} como completada`, exact: true }).click();
  await expect(page.getByRole('heading', { name: press, exact: true })).toBeVisible();
  await expect(weight(1)).toHaveValue('82.5');
  await expect(weight(2)).toHaveValue('82.5');
  await weight(1).fill('85');
  await complete(1);
  await expect(page.getByRole('heading', { name: row, exact: true })).toBeVisible();
  await complete(1);
  await expect(page.getByRole('heading', { name: press, exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Salir de la sesión', exact: true }).click();
  await page.getByRole('dialog', { name: '¿Salir de la sesión?' }).getByRole('button', { name: 'Salir', exact: true }).click();
  await page.getByRole('link', { name: 'Continuar entrenamiento', exact: true }).click();
  await expect(page.getByRole('heading', { name: press, exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Serie 2', exact: true })).toHaveAttribute('data-next-set', 'true');
  await expect(weight(1)).toHaveValue('85');
  await expect(weight(2)).toHaveValue('82.5');
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);
});
