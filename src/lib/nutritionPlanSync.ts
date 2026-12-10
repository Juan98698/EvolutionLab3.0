import type { DayOfWeek, NutritionPlan } from '../types/nutrition.types';
import { supabase } from './supabaseClient';

type VersionChoice = 'local' | 'remote';
export type NutritionChoices = Record<string, VersionChoice>;
export type NutritionConflict = { key: string; label: string; local: unknown; remote: unknown };
type ObjectValue = Record<string, unknown>;

function isRecord(value: unknown): value is ObjectValue {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function sameNutritionValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((value, i) => sameNutritionValue(value, b[i]));
  if (!isRecord(a) || !isRecord(b)) return false;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every(key => sameNutritionValue(a[key], b[key]));
}

const fieldLabels: Record<string, string> = {
  nombre: 'Nombre', horario: 'Horario', orden: 'Orden', foods: 'Alimentos', meals: 'Comidas', datos_plan: 'Menú',
  equivalencias: 'Equivalencias', recomendaciones: 'Recomendaciones', target_calorias: 'Calorías objetivo',
  target_proteina_g: 'Proteína objetivo', target_carbohidratos_g: 'Carbohidratos objetivo', target_grasa_g: 'Grasas objetivo',
  ajuste_calorico_pct: 'Ajuste calórico', objetivo: 'Objetivo', modo: 'Modo', valoracion_id: 'Valoración',
  aguaRecomendada: 'Agua recomendada', vigenciaDias: 'Vigencia', incluirEquivalenciasPdf: 'Equivalencias en el PDF',
  completado: 'Consumo registrado', notas: 'Notas', cantidad: 'Cantidad y nutrientes',
  lunes: 'Lunes', martes: 'Martes', miercoles: 'Miércoles', jueves: 'Jueves', viernes: 'Viernes',
  sabado: 'Sábado', domingo: 'Domingo', todos: 'Todos los días',
};

function keyed(items: unknown[]): items is (ObjectValue & { id: string })[] {
  return items.every(item => isRecord(item) && typeof item.id === 'string')
    && new Set(items.map(item => (item as ObjectValue).id)).size === items.length;
}

export function nutritionPlanContent(plan: NutritionPlan) {
  const { id: _id, created_at: _created, updated_at: _updated, ...content } = plan;
  return content;
}

export function mergeNutritionPlans(
  base: NutritionPlan | null | undefined, local: NutritionPlan, remote: NutritionPlan, choices: NutritionChoices = {},
): { plan: NutritionPlan; conflicts: NutritionConflict[] } {
  const conflicts: NutritionConflict[] = [];
  function choose(path: string[], label: string[], mine: unknown, theirs: unknown): unknown {
    const key = JSON.stringify(path);
    conflicts.push({ key, label: label.join(' › ') || 'Dieta completa', local: mine, remote: theirs });
    return choices[key] === 'local' ? mine : theirs;
  }
  function merge(before: unknown, mine: unknown, theirs: unknown, path: string[], label: string[]): unknown {
    if (sameNutritionValue(mine, theirs) || sameNutritionValue(before, theirs)) return mine;
    if (sameNutritionValue(before, mine)) return theirs;

    if (isRecord(before) && isRecord(mine) && isRecord(theirs)) {
      // These fields describe one measurement. Merge the athlete's checkmark separately.
      if (path[path.length - 2] === 'foods') {
        const { completado: wasDone, notas: oldNotes, ...oldFood } = before;
        const { completado: myDone, notas: myNotes, ...myFood } = mine;
        const { completado: theirDone, notas: theirNotes, ...theirFood } = theirs;
        const food = sameNutritionValue(oldFood, theirFood) ? myFood
          : sameNutritionValue(oldFood, myFood) || sameNutritionValue(myFood, theirFood) ? theirFood
            : choose([...path, 'cantidad'], [...label, fieldLabels.cantidad], myFood, theirFood) as ObjectValue;
        return {
          ...food,
          completado: merge(wasDone, myDone, theirDone, [...path, 'completado'], [...label, fieldLabels.completado]),
          notas: merge(oldNotes, myNotes, theirNotes, [...path, 'notas'], [...label, fieldLabels.notas]),
        };
      }
      return Object.fromEntries([...new Set([...Object.keys(before), ...Object.keys(mine), ...Object.keys(theirs)])]
        .map(key => [key, merge(before[key], mine[key], theirs[key], [...path, key], key === 'days' ? label : [...label, fieldLabels[key] || key])])
        .filter(([, value]) => value !== undefined));
    }
    if (Array.isArray(before) && Array.isArray(mine) && Array.isArray(theirs)
      && ['foods', 'meals'].includes(path[path.length - 1]) && keyed(before) && keyed(mine) && keyed(theirs)) {
      const byId = (items: typeof before) => new Map(items.map(item => [item.id, item]));
      const [baseItems, localItems, remoteItems] = [byId(before), byId(mine), byId(theirs)];
      return [...new Set([...remoteItems.keys(), ...localItems.keys()])].map(id => {
        const item = remoteItems.get(id) || localItems.get(id);
        return merge(baseItems.get(id), localItems.get(id), remoteItems.get(id), [...path, id], [...label, String(item?.nombre || id)]);
      }).filter(value => value !== undefined);
    }
    return choose(path, label, mine, theirs);
  }
  const ours = nutritionPlanContent(local);
  const theirs = nutritionPlanContent(remote);
  const content = base && base.id === remote.id
    ? merge(nutritionPlanContent(base), ours, theirs, [], [])
    : sameNutritionValue(ours, theirs) ? theirs : choose([], [], ours, theirs);
  return { plan: { ...remote, ...(content as ReturnType<typeof nutritionPlanContent>) }, conflicts };
}

export async function readActiveNutritionPlan(athleteId: string): Promise<NutritionPlan | null> {
  const { data, error } = await supabase.from('planes_nutricionales').select('*').eq('cliente_id', athleteId)
    .eq('activo', true).order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  return data as NutritionPlan | null;
}

export async function writeNutritionPlan(plan: NutritionPlan, remote: NutritionPlan | null): Promise<NutritionPlan | null> {
  const payload = { ...nutritionPlanContent(plan), updated_at: new Date().toISOString() };
  if (remote?.id) {
    const query = supabase.from('planes_nutricionales').update(payload)
      .eq('id', remote.id).eq('cliente_id', plan.cliente_id).eq('activo', true);
    const { data, error } = await (remote.updated_at ? query.eq('updated_at', remote.updated_at) : query.is('updated_at', null))
      .select('*').maybeSingle();
    if (error) throw error;
    return data as NutritionPlan | null;
  }
  const { data, error } = await supabase.from('planes_nutricionales').insert([payload]).select('*').single();
  if (error?.code === '23505') return null;
  if (error) throw error;
  return data as NutritionPlan | null;
}

export async function syncFoodCompletion(
  athleteId: string, planId: string, dayKey: DayOfWeek, mealId: string, foodId: string, completed: boolean,
): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const plan = await readActiveNutritionPlan(athleteId);
    if (!plan || plan.id !== planId) return;
    const day = plan.datos_plan.days[dayKey];
    const meal = day?.meals.find(item => item.id === mealId);
    const food = meal?.foods.find(item => item.id === foodId);
    if (!food || !meal || Boolean(food.completado) === completed) return;
    const meals = day.meals.map(item => item.id === mealId
      ? { ...item, foods: item.foods.map(entry => entry.id === foodId ? { ...entry, completado: completed } : entry) }
      : item);
    const updated = { ...plan, datos_plan: { ...plan.datos_plan, days: { ...plan.datos_plan.days, [dayKey]: { ...day, meals } } } };
    if (await writeNutritionPlan(updated, plan)) return;
  }
}
