import { useEffect, useRef, useState } from 'react';
import type { DeloadReviewResult, PlanData } from '../types/database.types';
import { supabase } from '../lib/supabaseClient';
import { normalizePlan } from '../lib/normalizePlan';
import { bindPlanSnapshot, PERIODIZATION_SYNCED_EVENT, persistPlanSnapshot, readPlanSnapshot } from '../lib/planCache';
import { loadAthletePlan } from '../lib/athletePlanQuery';

type Callbacks = { showToast: (message: string, type: 'info' | 'error') => void; refreshProfile: () => void };

export type AthletePlanNotice =
  | { kind: 'update' }
  | { kind: 'deload'; pendingReasons: string[]; reviews: DeloadReviewResult[] };

export const DELOAD_PENDING_LABEL = 'Pendiente de revisión del entrenador';

type NoticeState = { notice: AthletePlanNotice; markers: [key: string, value: string][] };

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
  const [planNotice, setPlanNotice] = useState<NoticeState | null>(null);
  const latest = useRef(callbacks);
  latest.current = callbacks;
  useEffect(() => {
    let cancelled = false;
    let generation = 0;
    setPlan(cachedPlan(userId));
    setPlanCreatorId(undefined);
    setPlanNotice(null);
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
          setPlanNotice(null);
          if (!isSoloClient) latest.current.showToast('No tienes un plan activo asignado.', 'info');
          return;
        }
        let next = normalizePlan(row.datos_plan);
        const config = next.periodizationConfig;
        if (config) {
          const key = `evolution:plan-updates-seen:${userId}`;
          const marker = JSON.stringify([row.id, config.last_periodization_operation, config.last_volume_review]);
          const pending = (config.pending_volume_proposals ?? []).filter(proposal => proposal.kind === 'deload');
          const reviews = config.last_deload_reviews ?? [];
          const pendingKey = `${key}:descargas-pendientes`;
          const reviewKey = `${key}:descargas-revisadas`;
          const pendingMarker = JSON.stringify([row.id, pending.map(proposal => proposal.id)]);
          const reviewMarker = JSON.stringify([row.id, reviews.map(review => review.proposalId)]);
          const hasNewPending = pending.length > 0 && localStorage.getItem(pendingKey) !== pendingMarker;
          const hasNewReview = reviews.length > 0 && localStorage.getItem(reviewKey) !== reviewMarker;

          if (hasNewPending || hasNewReview) {
            const markers: NoticeState['markers'] = [[key, marker]];
            if (hasNewPending) markers.push([pendingKey, pendingMarker]);
            if (hasNewReview) markers.push([reviewKey, reviewMarker]);
            setPlanNotice({
              notice: {
                kind: 'deload',
                pendingReasons: [...new Set(pending.map(proposal => proposal.reason))],
                reviews: hasNewReview ? reviews : [],
              },
              markers,
            });
          } else if (config.has_new_updates && !pending.length && localStorage.getItem(key) !== marker) {
            setPlanNotice({ notice: { kind: 'update' }, markers: [[key, marker]] });
          } else if (config.has_new_updates && pending.length > 0) {
            // The persistent pending section already explains this plan version.
            localStorage.setItem(key, marker);
          }
          if (config.has_new_updates) {
            next = { ...next, periodizationConfig: { ...config, has_new_updates: false } };
          }
        }
        setPlan(next);
        setPlanCreatorId(row.creador_id ?? undefined);
        persistPlanSnapshot(next, userId, row.id);
      } catch {
        if (stale()) return;
        const local = cachedPlan(userId);
        setPlan(local);
        latest.current.showToast(local ? 'Plan cargado sin conexión.' : 'No pudimos cargar tu plan. Comprueba tu conexión.', local ? 'info' : 'error');
      } finally { if (!stale()) setLoadingPlan(false); }
    };
    void fetchPlan();
    const onPeriodizationSynced = (event: Event) => {
      if ((event as CustomEvent<string>).detail === userId) void fetchPlan();
    };
    window.addEventListener(PERIODIZATION_SYNCED_EVENT, onPeriodizationSynced);
    const channel = supabase.channel(`plan-updates:${userId}`).on('broadcast', { event: 'plan-updated' }, () => {
      if (cancelled) return;
      void fetchPlan();
      latest.current.refreshProfile();
    }).subscribe();
    return () => {
      cancelled = true;
      window.removeEventListener(PERIODIZATION_SYNCED_EVENT, onPeriodizationSynced);
      void supabase.removeChannel(channel);
    };
  }, [userId, isSoloClient]);
  const dismissPlanNotice = () => {
    setPlanNotice(null);
    try {
      for (const [key, value] of planNotice?.markers ?? []) localStorage.setItem(key, value);
    } catch { /* Dismiss the dialog even when the browser cannot store the read markers. */ }
  };
  return { plan, setPlan, loadingPlan, planCreatorId, planNotice: planNotice?.notice ?? null, dismissPlanNotice };
}
