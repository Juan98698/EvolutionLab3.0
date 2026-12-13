import type { Exercise, PeriodizationConfig } from '../types/database.types';
import { isFunctionalExercise, kgToLbs } from './exerciseUtils';
import { getExerciseOneRepMax, getPrescribedLoadDetailed, parseRepsRange, resolveProgressionEngine } from './periodizationCalculations';
import type { LoadPrescription } from './periodizationCalculations';
import { canonicalPlanVariableKey } from './planEditing';

const numericKg = /^(\d+(?:[.,]\d+)?)\s*(?:kg)?$/i;
const previousOneRepMaxLoad = /^🤖\s*Peso ajustado a\s+(\d+(?:[.,]\d+)?)\s*kg según tu 1RM actualizado\b/i;
const rangeProgressionLoad = /^🤖\s*Rango completado\s*\([^)]*\)\.\s*Peso ajustado a\s+(\d+(?:[.,]\d+)?)\s*kg\s+para retomar desde\b/i;

export function isWorkoutWeightField(key: string): boolean {
  return /(?:peso|carga)/i.test(canonicalPlanVariableKey(key));
}

export function resolveWorkoutLoad(exercise: Exercise, config?: PeriodizationConfig, defaultWeight = '') {
  const variables = exercise.variables || {};
  const normalized = Object.fromEntries(Object.entries(variables).map(([key, value]) => [canonicalPlanVariableKey(key), value]));
  const weightField = Object.keys(normalized).find(isWorkoutWeightField);
  const rawWeight = String(normalized.peso || (weightField ? normalized[weightField] : '') || defaultWeight).trim();
  const automatic = rawWeight.startsWith('🤖');
  const storedWeight = rawWeight.replace(/^🤖\s*/, '').trim();
  const note = exercise.progression_notes || '';
  const kg = storedWeight.match(numericKg)?.[1];
  const rangeLoad = note.match(rangeProgressionLoad)?.[1];
  const hasStoredRangeProgression = kg && rangeLoad && Number(kg.replace(',', '.')) === Number(rangeLoad.replace(',', '.'));
  let calculation: LoadPrescription | undefined;

  if (config?.enabled && resolveProgressionEngine(exercise) === 'rir_auto' && !isFunctionalExercise(exercise)
    && (!storedWeight || kg) && !hasStoredRangeProgression) {
    const oneRM = getExerciseOneRepMax(exercise.nombre, config.marcas_1rm || {});
    const reps = parseRepsRange(normalized.reps_objetivo || '')?.repsMin
      || parseRepsRange(normalized.repeticiones || normalized.reps || '')?.repsMin;
    if (oneRM > 0 && reps) {
      const targetRIR = parseRepsRange(normalized.rir || '')?.repsMin ?? 2;
      const result = getPrescribedLoadDetailed(oneRM, reps, targetRIR, config.formula_preferida, config.redondeo_peso || 2.5);
      if (Number.isFinite(result.weight) && result.weight > 0) calculation = result;
    }
  }

  // A generated 1RM note may belong to a previous prescription. Keep the rest of the coach's guidance.
  const progressionNote = calculation ? note.split(' | ').filter(part => {
    const previous = part.trim().match(previousOneRepMaxLoad)?.[1];
    return !previous || Number(previous.replace(',', '.')) === calculation.weight;
  }).join(' | ') : note;

  return {
    weight: calculation ? `${calculation.weight} kg` : storedWeight,
    automatic: Boolean(calculation) || automatic,
    calculation,
    progressionNote,
  };
}

export function workoutWeightInput(weight: string, unit: 'kg' | 'lbs'): string {
  const kg = weight.trim().match(numericKg)?.[1]?.replace(',', '.');
  if (kg === undefined) return weight;
  return unit === 'lbs' ? String(kgToLbs(kg)) : kg;
}
