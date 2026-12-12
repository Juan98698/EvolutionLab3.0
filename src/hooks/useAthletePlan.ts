import { useEffect, useRef, useState } from 'react';
import type { PlanData } from '../types/database.types';
import { supabase } from '../lib/supabaseClient';
import { normalizePlan } from '../lib/normalizePlan';
import { bindPlanSnapshot, persistPlanSnapshot, readPlanSnapshot } from '../lib/planCache';
import { loadAthletePlan } from '../lib/athletePlanQuery';

type Callbacks = { showToast: (message: string, type: 'info' | 'error') => void; onUpdates: () => void; refreshProfile: () => void };
function cachedPlan(userId: string | undefined): PlanData | null {
  try {
    const snapshot = readPlanSnapshot(userId);
    return snapshot ? normalizePlan(snapshot) : null;
  } catch { return null; }
}

/** Owns network, offline recovery and realtime updates for one account. */
export function useAthletePlan(userId: string | undefined, isSoloClient: boolean, callbacks: Callbacks) {
  const [plan, setPlan] = useState<PlanData | null>(() => cachedPlan(userId));
  const [planCreatorId, setPlanCreatorId] = useState<string>();
  const [loadingPlan, setLoadingPlan] = useState(true);
  const latest = useRef(callbacks);
  latest.current = callbacks;
  useEffect(() => {
    let cancelled = false;
    let generation = 0;
    setPlan(cachedPlan(userId));
    setPlanCreatorId(undefined);
    if (!userId) { setLoadingPlan(false); return; }
    const fetchPlan = async () => {
      const request = ++generation;
      const stale = () => cancelled || request !== generation;
      setLoadingPlan(true);
      try {
        const { data, error } = await loadAthletePlan(userId);
        if (stale()) return;
        if (error) throw error;
        const row = data?.[0];
        if (!row?.datos_plan || !Object.keys(row.datos_plan).length) {
          // A successful empty response revokes the active snapshot. Offline
          // recovery is reserved for genuine transport/server failures.
          if (localStorage.getItem('evolution_plan_owner') === userId) bindPlanSnapshot(null);
          setPlan(null);
          setPlanCreatorId(undefined);
          if (!isSoloClient) latest.current.showToast('No tienes un plan activo asignado.', 'info');
          return;
        }
        let next = normalizePlan(row.datos_plan);
        if (next.periodizationConfig?.has_new_updates) {
          latest.current.onUpdates();
          next = { ...next, periodizationConfig: { ...next.periodizationConfig, has_new_updates: false } };
          // Acknowledgement does not block displaying the received plan.
          void Promise.resolve(supabase.from('planes').update({ datos_plan: next }).eq('id', row.id)).catch(() => {});
        }
        setPlan(next);
        setPlanCreatorId(row.creador_id ?? undefined);
        persistPlanSnapshot(next, userId);
      } catch {
        if (stale()) return;
        const local = cachedPlan(userId);
        setPlan(local);
        latest.current.showToast(local ? 'Plan cargado sin conexión.' : 'No pudimos cargar tu plan. Comprueba tu conexión.', local ? 'info' : 'error');
      } finally { if (!stale()) setLoadingPlan(false); }
    };
    void fetchPlan();
    const channel = supabase.channel(`plan-updates:${userId}`).on('broadcast', { event: 'plan-updated' }, () => {
      if (cancelled) return;
      void fetchPlan();
      latest.current.refreshProfile();
    }).subscribe();
    return () => { cancelled = true; void supabase.removeChannel(channel); };
  }, [userId, isSoloClient]);
  return { plan, setPlan, loadingPlan, planCreatorId };
}
