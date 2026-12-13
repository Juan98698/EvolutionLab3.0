import type { PlanData } from '../types/database.types';

export const PERIODIZATION_SYNCED_EVENT = 'pwa-periodization-synced';

export function readPlanSnapshot(userId: string | undefined): PlanData | null {
  try {
    if (!userId || localStorage.getItem('evolution_plan_owner') !== userId) return null;
    const plan = JSON.parse(localStorage.getItem('pwa_client_plan') ?? 'null');
    return plan && typeof plan === 'object' && !Array.isArray(plan) ? plan : null;
  } catch {
    return null;
  }
}

/** Compatibility snapshot for existing screens, with explicit account provenance. */
export function persistPlanSnapshot(plan: PlanData, userId: string, planId?: string): void {
  if (localStorage.getItem('evolution_plan_owner') !== userId) localStorage.removeItem('evolution_plan_id');
  localStorage.setItem('pwa_client_plan', JSON.stringify(plan));
  localStorage.setItem('evolution_plan_owner', userId);
  if (planId) localStorage.setItem('evolution_plan_id', planId);
}

export function readPlanSnapshotId(userId: string): string | undefined {
  try {
    if (localStorage.getItem('evolution_plan_owner') === userId) {
      return localStorage.getItem('evolution_plan_id') ?? undefined;
    }
  } catch { /* The session can still be logged without a cached plan identifier. */ }
  return undefined;
}

export function bindPlanSnapshot(userId: string | null): void {
  if (userId && localStorage.getItem('evolution_plan_owner') === userId) return;
  const previous = localStorage.getItem('pwa_client_plan');
  if (previous) {
    const owner = localStorage.getItem('evolution_plan_owner') || 'unassigned';
    localStorage.setItem(`evolution:archived-plan:${owner}`, previous);
  }
  localStorage.removeItem('pwa_client_plan');
  localStorage.removeItem('evolution_plan_owner');
  localStorage.removeItem('evolution_plan_id');
}
