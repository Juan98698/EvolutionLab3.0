import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { DayOfWeek, NutritionPlan } from '../../types/nutrition.types';
import type { Profile, ValoracionAntropometrica } from '../../types/database.types';
import { getNutritionDraft, getNutritionDraftAsync } from '../../lib/nutritionDraftStore';
import { createPlanFromValuation, getPlanOffline, healPlanFoodItems, savePlanOffline, sortMealsChronologically } from '../../lib/nutritionEngine';
import { readNutritionWork, saveNutritionWork, type NutritionWork } from '../../lib/nutritionOfflineStore';
import {
  mergeNutritionPlans, nutritionPlanContent, readActiveNutritionPlan, sameNutritionValue,
  writeNutritionPlan, type NutritionChoices, type NutritionConflict,
} from '../../lib/nutritionPlanSync';
import { supabase } from '../../lib/supabaseClient';

type SyncState = 'idle' | 'pending' | 'syncing' | 'conflict' | 'error' | 'storage-error';
type Review = { remote: NutritionPlan; conflicts: NutritionConflict[] };

function fromLegacy(plan: NutritionPlan | undefined, ownerId: string) {
  return plan && (!ownerId || plan.entrenador_id === ownerId) ? healPlanFoodItems(plan) : undefined;
}

function sortMeals(plan: NutritionPlan): NutritionPlan {
  return {
    ...plan,
    datos_plan: {
      ...plan.datos_plan,
      days: Object.fromEntries(Object.entries(plan.datos_plan.days).map(([key, day]) => [
        key, { ...day, meals: sortMealsChronologically(day.meals) },
      ])),
    },
  };
}

export function useNutritionPlanEditor(
  isOpen: boolean, athlete: Profile, ownerId: string, valuation: ValoracionAntropometrica | null | undefined,
  showToast?: (message: string, type: 'success' | 'error' | 'info') => void,
) {
  const [plan, setPlan] = useState(() => fromLegacy(getNutritionDraft(athlete.id)?.plan, ownerId)
    || createPlanFromValuation(athlete.id, valuation, ownerId || undefined));
  const [activeDayKey, setActiveDayKey] = useState<DayOfWeek>(() => {
    const legacy = getNutritionDraft(athlete.id);
    return fromLegacy(legacy?.plan, ownerId) ? legacy!.activeDayKey : 'lunes';
  });
  const [loading, setLoading] = useState(true);
  const [resolvedValuation, setResolvedValuation] = useState(valuation);
  const [syncState, setSyncState] = useState<SyncState>('idle');
  const [review, setReview] = useState<Review | null>(null);
  const [dirty, setDirty] = useState(false);
  const work = useRef<NutritionWork | null>(null);
  const syncing = useRef(false);

  const persist = useCallback(async (entry: NutritionWork) => {
    if (!entry.ownerId) return;
    try {
      await saveNutritionWork(entry);
    } catch (error) {
      setSyncState('storage-error');
      throw error;
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let closed = false;
    setLoading(true);
    async function load() {
      const cached = ownerId ? await readNutritionWork(ownerId, athlete.id) : undefined;
      const legacy = cached ? null : await getNutritionDraftAsync(athlete.id);
      const legacyPlan = fromLegacy(legacy?.plan, ownerId);
      let latestValuation = valuation;
      let remote: NutritionPlan | null | undefined;
      if (!cached?.dirty && !cached?.pending && !legacyPlan && navigator.onLine) {
        try {
          remote = await readActiveNutritionPlan(athlete.id);
        } catch { /* A saved copy is still available when the connection fails. */ }
        if (!latestValuation) {
          try {
            const { data } = await supabase.from('valoraciones_antropometricas').select('*').eq('cliente_id', athlete.id)
              .order('fecha', { ascending: false }).limit(1).maybeSingle();
            if (data) latestValuation = data as ValoracionAntropometrica;
          } catch { /* The valuation is optional. */ }
        }
      }
      const offlinePlan = remote === undefined && !cached && !legacyPlan
        ? fromLegacy(await getPlanOffline(athlete.id).catch(() => undefined), ownerId)
        : undefined;
      if (closed) return;
      const loaded = healPlanFoodItems(remote || (remote === undefined && (cached?.plan || legacyPlan || offlinePlan))
        || createPlanFromValuation(athlete.id, latestValuation, ownerId || undefined));
      // Older drafts have no original snapshot. Keep them available for review.
      const entry: NutritionWork = {
        ownerId, athleteName: athlete.nombre, plan: loaded,
        base: remote !== undefined ? (remote ? loaded : null) : cached?.base,
        dirty: cached?.dirty ?? Boolean(legacyPlan), pending: cached?.pending ?? false,
        activeDayKey: cached?.activeDayKey || (legacyPlan ? legacy!.activeDayKey : 'lunes'),
        revision: Math.max(Date.now(), (cached?.revision || 0) + 1),
      };
      work.current = entry;
      setPlan(loaded);
      setResolvedValuation(latestValuation);
      setActiveDayKey(entry.activeDayKey);
      setDirty(entry.dirty);
      setSyncState(entry.pending ? 'pending' : 'idle');
      setLoading(false);
      // Cache known cloud plans and migrate any old draft without clearing it.
      if (entry.base || entry.dirty || entry.pending) void persist(entry).catch(() => {});
    }
    void load();
    return () => { closed = true; };
  }, [isOpen, athlete.id, athlete.nombre, ownerId, valuation, persist]);

  useLayoutEffect(() => {
    const previous = work.current;
    if (!isOpen || loading || !previous || previous.ownerId !== ownerId || previous.plan.cliente_id !== athlete.id) return;
    if (previous.plan === plan && previous.activeDayKey === activeDayKey) return;
    const changed = previous.plan !== plan;
    const entry = { ...previous, plan, activeDayKey, dirty: previous.dirty || changed, revision: previous.revision + 1 };
    work.current = entry;
    setDirty(entry.dirty);
    if (entry.dirty || entry.pending || entry.base) void persist(entry).catch(() => {});
    if (changed) setReview(null);
  }, [activeDayKey, athlete.id, isOpen, loading, ownerId, persist, plan]);

  const sync = useCallback(async (choices?: NutritionChoices, reviewedRemote?: NutritionPlan) => {
    const queued = work.current;
    if (!queued?.pending || syncing.current || !navigator.onLine) return;
    syncing.current = true;
    setSyncState('syncing');
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const row = await readActiveNutritionPlan(athlete.id);
        const remote = row ? healPlanFoodItems(row) : null;
        const local = sortMeals(queued.plan);
        if (!remote && (queued.base?.id || local.id)) {
          throw new Error('La dieta de la nube ya no está activa. Se conservó la copia local.');
        }
        const resolving = remote && reviewedRemote && sameNutritionValue(remote, reviewedRemote);
        const merged = remote ? mergeNutritionPlans(queued.base, local, remote, resolving ? choices : undefined) : null;
        if (merged?.conflicts.some(conflict => !resolving || !choices?.[conflict.key])) {
          setReview({ remote: remote!, conflicts: merged.conflicts });
          setSyncState('conflict');
          return;
        }
        const next = merged ? sortMeals(merged.plan) : local;
        const matching = remote && sameNutritionValue(nutritionPlanContent(remote), nutritionPlanContent(next));
        const saved = matching ? remote : await writeNutritionPlan(next, remote);
        if (!saved) continue;
        const latest = work.current;
        if (!latest || latest.ownerId !== queued.ownerId || latest.plan.cliente_id !== athlete.id) return;
        const stored = await readNutritionWork(latest.ownerId, athlete.id);
        if (latest.plan !== queued.plan || work.current !== latest || (stored && stored.revision > latest.revision)) {
          // An edit made during the request stays in the queue.
          setSyncState('pending');
          return;
        }
        const confirmed = healPlanFoodItems(saved);
        const entry = { ...latest, plan: confirmed, base: confirmed, dirty: false, pending: false, revision: latest.revision + 1 };
        await persist(entry);
        work.current = entry;
        setPlan(confirmed);
        setDirty(false);
        setReview(null);
        setSyncState('idle');
        void savePlanOffline(confirmed).catch(() => {});
        showToast?.('Plan nutricional guardado exitosamente.', 'success');
        return;
      }
      setSyncState('error');
    } catch {
      setSyncState(current => current === 'storage-error' ? current : 'error');
    } finally {
      syncing.current = false;
    }
  }, [athlete.id, persist, showToast]);

  useEffect(() => {
    if (!isOpen || loading) return;
    const reconnect = () => { void sync(); };
    reconnect();
    window.addEventListener('online', reconnect);
    return () => window.removeEventListener('online', reconnect);
  }, [isOpen, loading, sync]);

  async function save() {
    const previous = work.current;
    if (!previous || !ownerId || syncing.current || loading) return;
    const entry = { ...previous, pending: true, dirty: true, revision: previous.revision + 1 };
    work.current = entry;
    setDirty(true);
    setReview(null);
    try {
      await persist(entry);
      setSyncState('pending');
      await sync();
    } catch { /* Keep the editor open so the user can retry the local save. */ }
  }

  return { plan, setPlan, activeDayKey, setActiveDayKey, loading, syncState, dirty, review, save, sync, resolvedValuation };
}
