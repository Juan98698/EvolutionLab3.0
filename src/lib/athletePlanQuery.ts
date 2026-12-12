import { supabase } from './supabaseClient';
import { markStartup } from './startupPerformance';

async function queryActivePlan(ownerId: string) {
  markStartup('athlete-plan-request');
  try {
    return await supabase.from('planes').select('*').eq('cliente_id', ownerId).eq('activo', true)
      .order('created_at', { ascending: false }).limit(1);
  } finally {
    markStartup('athlete-plan-settled');
  }
}

let startupPlan: { ownerId: string; expiresAt: number; request: ReturnType<typeof queryActivePlan> } | undefined;

export function preloadAthletePlan(ownerId: string) {
  const now = Date.now();
  if (startupPlan?.ownerId === ownerId && startupPlan.expiresAt > now) return;
  const request = queryActivePlan(ownerId);
  // The screen owns error handling. This request can finish before it mounts.
  void request.catch(() => {});
  startupPlan = { ownerId, expiresAt: now + 15_000, request };
}

export function loadAthletePlan(ownerId: string) {
  if (startupPlan?.ownerId === ownerId) {
    const pending = startupPlan;
    startupPlan = undefined;
    if (pending.expiresAt > Date.now()) {
      return pending.request.then(
        result => result.error ? queryActivePlan(ownerId) : result,
        () => queryActivePlan(ownerId),
      );
    }
  }
  return queryActivePlan(ownerId);
}
