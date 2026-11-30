import type { EjercicioGlobal, GlobalVariable, PlanData } from '../../../types/database.types';
import { convertLocalDaysToTrainingDays, type LocalDay } from '../../../lib/athleteTemplates';
import { cleanOrphanBlocks } from '../../../lib/exerciseBlockUtils';
import { normalizeSearchText } from '../../../lib/exerciseSearch';
import { canonicalPlanVariableKey } from '../../../lib/planEditing';
import { persistPlanSnapshot } from '../../../lib/planCache';
import { supabase } from '../../../lib/supabaseClient';

export const REST_WEEK: Record<string, number> = { '0': -1, '1': -1, '2': -1, '3': -1, '4': -1, '5': -1, '6': -1 };
export const newDayId = () => 'day_' + Math.random().toString(36).substring(2, 9);
export const newExerciseId = () => 'ex_' + Math.random().toString(36).substring(2, 9);
export const todayISO = () => new Date().toISOString().split('T')[0];
export const variableKey = (variable: GlobalVariable) => canonicalPlanVariableKey(variable.id || variable.label);

export type ShowToast = (message: string, type?: 'success' | 'error' | 'info') => void;
export type LoadTarget = { dayId: string; exId: string; varKey: string };

export const createDefaultDay = (index: number): LocalDay => ({
  id: newDayId(),
  name: `Día ${index + 1}`,
  exercises: Array.from({ length: 3 }, () => ({ id: newExerciseId(), nombre: '', grupoMuscular: '', variables: {} })),
});

export function exerciseVariableValue(values: Record<string, string> | undefined, variable: GlobalVariable): string {
  if (!values) return '';
  const key = variableKey(variable);
  for (const candidate of [key, variable.id, variable.label.toLowerCase().trim()]) {
    if (Object.prototype.hasOwnProperty.call(values, candidate)) return values[candidate] ?? '';
  }
  return Object.entries(values).find(([alias]) => canonicalPlanVariableKey(alias) === key)?.[1] ?? '';
}

export function fitWeekdayMapping(mapping: Record<string, number> | undefined, dayCount: number) {
  return Object.fromEntries(Object.keys(REST_WEEK).map(key => {
    const slot = mapping?.[key] ?? -1;
    return [key, Number.isInteger(slot) && slot >= 0 && slot < dayCount ? slot : -1];
  }));
}

export function indexCatalog(catalog: EjercicioGlobal[]) {
  const byName = new Map<string, EjercicioGlobal>();
  for (const exercise of catalog) {
    const key = normalizeSearchText(exercise.nombre);
    if (!byName.has(key)) byName.set(key, exercise);
  }
  return byName;
}

interface Draft {
  portada: NonNullable<PlanData['portada']>;
  globalVariables: GlobalVariable[];
  variableDefinitions: Record<string, string>;
  days: LocalDay[];
  weekdayMapping: Record<string, number>;
}

export function serializeQuickStartPlan(draft: Draft, previous: PlanData | null, catalog: Map<string, EjercicioGlobal>): PlanData {
  const trainingDays = convertLocalDaysToTrainingDays(draft.days).map(day => ({
    ...day,
    exercises: cleanOrphanBlocks(day.exercises.filter(exercise => exercise.nombre.trim()).map(exercise => {
      const match = catalog.get(normalizeSearchText(exercise.nombre));
      const variables: Record<string, string> = Object.create(null);
      for (const [key, value] of Object.entries(exercise.variables)) {
        const canonical = canonicalPlanVariableKey(key);
        if (!(canonical in variables) || canonical === key) variables[canonical] = value;
      }
      for (const variable of draft.globalVariables) {
        const key = variableKey(variable);
        const legacyLabel = variable.label.toLowerCase().trim();
        if (canonicalPlanVariableKey(legacyLabel) !== key) delete variables[legacyLabel];
        variables[key] = exerciseVariableValue(exercise.variables, variable) || variable.defaultValue;
      }
      return {
        ...exercise,
        nombre_original: exercise.nombre_original || match?.nombre || '',
        image_url: exercise.image_url || match?.imagen_url || '',
        description: exercise.description || match?.descripcion || '',
        grupo_muscular: exercise.grupo_muscular || match?.grupo_muscular || '',
        variables,
      };
    })),
  }));

  const currentWeek = previous?.periodizationConfig?.semana_actual || 1;
  return {
    ...previous,
    portada: { ...previous?.portada, ...draft.portada },
    globalVariables: draft.globalVariables,
    variableDefinitions: draft.variableDefinitions,
    trainingDays,
    weekdayMapping: fitWeekdayMapping(draft.weekdayMapping, trainingDays.length),
    ...(previous?.microcycles && {
      microcycles: previous.microcycles.map(week => week.weekNumber === currentWeek ? { ...week, trainingDays } : week),
    }),
  };
}

export async function readActiveQuickStartPlan(userId: string) {
  const reply = await supabase.from('planes').select('id, datos_plan').eq('cliente_id', userId).eq('activo', true).maybeSingle();
  if (reply.error) throw reply.error;
  return (reply.data?.datos_plan as PlanData | undefined) ?? null;
}

export async function saveQuickStartPlan(userId: string, draft: Draft, catalog: Map<string, EjercicioGlobal>) {
  const { data, error } = await supabase.from('planes').select('id, datos_plan').eq('cliente_id', userId).eq('activo', true).maybeSingle();
  if (error) throw error;
  const plan = serializeQuickStartPlan(draft, data?.datos_plan || null, catalog);
  const saved = data
    ? await supabase.from('planes').update({ datos_plan: plan }).eq('id', data.id)
    : await supabase.from('planes').insert({ cliente_id: userId, creador_id: userId, activo: true, datos_plan: plan });
  if (saved.error) throw saved.error;
  try {
    persistPlanSnapshot(plan, userId);
  } catch (error) {
    console.warn('No se pudo guardar la copia local del plan:', error);
  }
}
