import type { PlanData } from '../types/database.types';
import { canonicalPlanVariableKey as canonical, createPlanVariables } from './planEditing';

const defaults = createPlanVariables('athlete');
/** Normalize historical formats without mutating the source or inventing exercises. */
export function normalizePlan(plan: PlanData): PlanData {
  const current = plan.globalVariables || [];
  const variables = defaults.map(v => ({ ...v, defaultValue: current.find(old => canonical(old.id) === v.id)?.defaultValue || v.defaultValue }));
  for (const custom of current) {
    if (!variables.some(v => v.id === canonical(custom.id))) variables.push({ ...custom });
  }
  return {
    ...plan, globalVariables: variables,
    trainingDays: (plan.trainingDays || []).map(day => ({
      ...day,
      exercises: (day.exercises || []).map((exercise, index) => {
        const legacy = exercise as typeof exercise & { name?: string; videoUrl?: string; imageData?: string; gifData?: string };
        const values = Object.fromEntries(Object.entries(exercise.variables || {}).map(([key, value]) => [canonical(key), String(value ?? '')]));
        for (const variable of variables) if (!values[variable.id]) values[variable.id] = variable.defaultValue;
        return {
          ...exercise, id: exercise.id || `${day.id}-exercise-${index}`,
          nombre: exercise.nombre ?? legacy.name ?? '', variables: values,
          video_url: exercise.video_url ?? legacy.videoUrl ?? '',
          image_url: exercise.image_url ?? legacy.imageData ?? '', gif_url: exercise.gif_url ?? legacy.gifData ?? '',
        };
      }),
    })),
  };
}
