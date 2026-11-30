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
