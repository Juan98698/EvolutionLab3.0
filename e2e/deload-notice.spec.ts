import { expect, test, type Page } from '@playwright/test';
import type { PlanData, VolumeProposal } from '../src/types/database.types';
import { reviewVolumeProposal } from '../src/lib/volumeReview';

const pendingLabel = 'Pendiente de revisión del entrenador';
const decisions = [
  { type: 'approve', title: 'Descarga aplicada', message: 'Tu entrenador aprobó y aplicó la descarga.' },
  { type: 'edit', title: 'Descarga aplicada', message: 'Tu entrenador editó las series y aplicó la descarga.' },
  { type: 'keep', title: 'Plan mantenido', message: 'Tu entrenador mantuvo las series de tu plan.' },
] as const;

function planWithDeload(proposal: VolumeProposal): PlanData {
  return {
    portada: { startDate: '2026-12-13', planVigenciaPlan: '28', userName: 'Juan Perez' },
    trainingDays: [{ id: 'day', name: 'Torso', exercises: [{
      id: 'exercise', nombre: 'Remo con barra', variables: { 'series de trabajo': '4', rir: '2' },
    }] }],
    periodizationConfig: { enabled: true, has_new_updates: true, pending_volume_proposals: [proposal] },
  };
}

async function openFixture(page: Page, plan: PlanData) {
  // The test adapter uses this fixture as the saved plan on the next load.
  await page.evaluate(data => localStorage.setItem('e2e:superset-plan', JSON.stringify(data)), plan);
  await page.reload();
}

for (const viewport of [{ width: 320, height: 568 }, { width: 1440, height: 900 }]) {
  test(`Aviso de descarga pendiente y resultado guardado a ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.clock.setFixedTime(new Date('2026-12-13T15:00:00Z'));
    await page.addInitScript(() => localStorage.setItem('pwa_push_prompt_dismissed_test-client-id', 'true'));
    await page.goto('/dashboard?preview=coached');

    for (const [index, decision] of decisions.entries()) {
      const proposal: VolumeProposal = {
        id: `deload-${decision.type}`, kind: 'deload',
        reason: index === 1 ? 'Descarga anticipada por fatiga.' : 'Descarga programada al cerrar el bloque.',
        changes: [{
          dayId: 'day', exerciseId: 'exercise', dayIndex: 0, exerciseIndex: 0, exerciseName: 'Remo con barra',
          fromSets: '4', fromVariables: { 'series de trabajo': '4', rir: '2' },
          variables: { 'series de trabajo': '2', rir: '4' },
        }],
      };
      const pending = planWithDeload(proposal);
      await openFixture(page, pending);
      const pendingDialog = page.getByRole('dialog', { name: pendingLabel, exact: true });
      await expect(pendingDialog).toBeInViewport({ ratio: 1, timeout: 15000 });
      await expect(pendingDialog.getByText(proposal.reason, { exact: true })).toBeVisible();
      await expect(pendingDialog.getByText(/Las series vigentes se conservan/)).toBeVisible();
      await pendingDialog.getByRole('button', { name: 'Entendido', exact: true }).click();
      await expect(pendingDialog).toBeHidden();
      await expect(page.locator('summary').filter({ hasText: pendingLabel })).toBeVisible();

      const reviewed = reviewVolumeProposal(pending, proposal.id, decision.type === 'edit'
        ? { type: 'edit', sets: [3] } : { type: decision.type });
      await openFixture(page, {
        ...pending,
        trainingDays: reviewed.trainingDays,
        periodizationConfig: {
          ...reviewed.periodizationConfig,
          last_deload_reviews: [reviewed.deloadReview!],
        },
      });
      const result = page.getByRole('dialog', { name: decision.title, exact: true });
      await expect(result).toBeInViewport({ ratio: 1, timeout: 15000 });
      await expect(result.getByText(decision.message, { exact: true })).toBeVisible();
      await expect(result.getByText(proposal.reason, { exact: true })).toBeVisible();
      await result.getByRole('button', { name: 'Entendido', exact: true }).click();
      await expect(result).toBeHidden();
      await expect(page.locator('summary').filter({ hasText: pendingLabel })).toHaveCount(0);
    }
  });
}
