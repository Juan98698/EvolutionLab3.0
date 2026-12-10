import type { NutritionPlan, DayOfWeek } from '../types/nutrition.types';
import { idbGet, idbSet, idbValuesWithPrefix, isIndexedDbAvailable } from './indexedDbStore';

export interface NutritionWork {
  ownerId: string;
  athleteName: string;
  plan: NutritionPlan;
  base?: NutritionPlan | null;
  activeDayKey: DayOfWeek;
  dirty: boolean;
  pending: boolean;
  revision: number;
}

export const NUTRITION_WORK_EVENT = 'nutrition-work-changed';
const prefix = (ownerId: string) => 'evolution_nutrition_work_' + ownerId + ':';
const workKey = (ownerId: string, athleteId: string) => prefix(ownerId) + athleteId;

function fromBrowser(key: string): NutritionWork | undefined {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) as NutritionWork : undefined;
  } catch {
    return undefined;
  }
}

export async function readNutritionWork(ownerId: string, athleteId: string): Promise<NutritionWork | undefined> {
  const key = workKey(ownerId, athleteId);
  const local = fromBrowser(key);
  const stored = await idbGet<NutritionWork>(key).catch(() => undefined);
  return [local, stored].filter((work): work is NutritionWork =>
    work?.ownerId === ownerId && work.plan?.cliente_id === athleteId)
    .sort((a, b) => b.revision - a.revision)[0];
}

export async function saveNutritionWork(work: NutritionWork): Promise<void> {
  const key = workKey(work.ownerId, work.plan.cliente_id);
  try {
    localStorage.setItem(key, JSON.stringify(work));
  } catch {
    if (!isIndexedDbAvailable()) throw new Error('El almacenamiento local no está disponible.');
    await idbSet(key, work);
    window.dispatchEvent(new Event(NUTRITION_WORK_EVENT));
    return;
  }
  void idbSet(key, work).catch(() => {});
  window.dispatchEvent(new Event(NUTRITION_WORK_EVENT));
}

export async function listNutritionWork(ownerId: string) {
  const byAthlete = new Map<string, NutritionWork>();
  const register = (work: NutritionWork | undefined) => {
    if (work?.ownerId !== ownerId || !work.plan?.cliente_id) return;
    if (work.revision >= (byAthlete.get(work.plan.cliente_id)?.revision || 0)) byAthlete.set(work.plan.cliente_id, work);
  };
  for (const work of await idbValuesWithPrefix<NutritionWork>(prefix(ownerId)).catch(() => [])) register(work);
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(prefix(ownerId))) register(fromBrowser(key));
    }
  } catch { /* IndexedDB remains available when localStorage is disabled. */ }
  return [...byAthlete.values()].filter(work => work.dirty || work.pending)
    .map(({ plan, athleteName, pending }) => ({ athleteId: plan.cliente_id, athleteName, pending }));
}
