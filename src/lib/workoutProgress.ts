import type { TrainingDay } from '../types/database.types';
import type { ActiveExercise, SeriesEntry, WorkoutDraft } from './workoutDraft';
import { isFunctionalExercise, kgToLbs } from './exerciseUtils';
import { computeBlockTags, computeNextExerciseStep, getPendingBlockSets } from './exerciseBlockUtils';

const parseNumericField = (val: string | undefined): number => {
  if (!val) return 0;
  const clean = val.trim();
  const range = clean.match(/^(\d+)\s*[-–]\s*(\d+)$/);
  if (range) return Math.round((parseInt(range[1], 10) + parseInt(range[2], 10)) / 2);
  const single = clean.match(/^[\d.]+/);
  return single ? parseFloat(single[0]) : 0;
};

const parseSeries = (val: string | undefined): number => {
  if (!val) return 3;
  const n = parseNumericField(val);
  return Math.max(1, Math.min(10, n || 3));
};

const parseReps = (val: string | undefined): number => {
  if (!val) return 10;
  const n = parseNumericField(val);
  return Math.max(1, Math.min(50, n || 10));
};

const parsePeso = (val: string | undefined): string => {
  if (!val) return '';
  // Strip the robot prefix if present
  return val.replace(/^🤖\s*/, '').trim();
};

const parseDescanso = (val: string | undefined): number => {
  if (!val) return 90;
  const n = parseNumericField(val);
  // If the parsed number is small (e.g. less than 30), it represents minutes. We convert it to seconds.
  const seconds = n < 30 ? Math.round(n * 60) : Math.round(n);
  return Math.max(30, seconds || 90);
};

export const isExerciseFinished = (ex: ActiveExercise): boolean => {
  return Boolean(ex.series && ex.series.length > 0 && ex.series.every(s => s.done));
};


export function buildWorkoutExercises(day: TrainingDay, idx: number, weightUnit: WorkoutDraft['weightUnit']): ActiveExercise[] {
  // Garantizar IDs estables y únicos para cada ejercicio para cálculo consistente de bloques
  const normalizedDayExercises = day.exercises.map((ex, exIdx) => ({
    ...ex,
    id: ex.id || `ex_${idx}_${exIdx}`,
  }));

  const blockTags = computeBlockTags(normalizedDayExercises);

  // Build ActiveExercise array from plan exercises
  return normalizedDayExercises.map((ex) => {
    const isFunc = isFunctionalExercise(ex);
    const vars = ex.variables || {};
    const variableKeys = Object.keys(vars);
    const workSeriesKey = variableKeys.find(key => key.toLowerCase().includes('series de trabajo'));
    const roundsKey = variableKeys.find(key => key.toLowerCase().includes('ronda'));
    const seriesKey = (isFunc ? roundsKey ?? workSeriesKey : workSeriesKey ?? roundsKey)
      ?? variableKeys.find(key => /series/i.test(key) && !/aproxim|calent|warm.up/i.test(key));
    const seriesRaw = seriesKey ? vars[seriesKey] : undefined;
    const numSeries = parseSeries(seriesRaw);

    const repsKey = Object.keys(vars).find(k => {
      const kl = k.toLowerCase();
      if (kl === 'reps_objetivo' || kl.includes('series')) return false;
      return kl.includes('repeticiones') || kl.includes('reps') || kl.includes('trabajo');
    });
    const repsRaw = repsKey ? vars[repsKey] : undefined;

    // Si la periodización ya recalculó un objetivo de reps coherente con
    // el nuevo peso (repsMin del rango, usado en la misma fórmula que
    // calculó el peso), se usa ese valor en vez del promedio del rango.
    // Si el ejercicio nunca tuvo un ajuste algorítmico (o el plan no usa
    // periodización), no existe 'reps_objetivo' y se cae al comportamiento
    // original (promedio del rango "10-12" definido por el entrenador).
    const repsObjetivoKey = Object.keys(vars).find(k => k.toLowerCase().trim() === 'reps_objetivo');
    const repsObjetivoRaw = repsObjetivoKey ? vars[repsObjetivoKey] : undefined;
    const repsObjetivoNum = repsObjetivoRaw
      ? parseInt(repsObjetivoRaw.replace(/^🤖\s*/, '').trim(), 10)
      : NaN;
    const numReps = (!isNaN(repsObjetivoNum) && repsObjetivoNum > 0)
      ? repsObjetivoNum
      : parseReps(repsRaw);

    const pesoKey = Object.keys(vars).find(k => {
      const kl = k.toLowerCase();
      return kl.includes('peso') || kl.includes('carga');
    });
    const pesoRaw = pesoKey ? vars[pesoKey] : undefined;
    const pesoSugerido = parsePeso(pesoRaw);

    const descansoKey = Object.keys(vars).find(k => {
      const kl = k.toLowerCase();
      return kl.includes('descanso') || kl.includes('pausa');
    });
    const descansoRaw = descansoKey ? vars[descansoKey] : undefined;
    const descanso = parseDescanso(descansoRaw);

    const rirKey = Object.keys(vars).find(k => {
      const kl = k.toLowerCase().trim();
      return kl === 'rir' || kl === 'rpe' || kl.includes('intensi');
    });
    const rirRaw = rirKey ? vars[rirKey] : '';

    const series: SeriesEntry[] = Array.from({ length: numSeries }, () => ({
      reps: numReps,
      peso: weightUnit === 'lbs' && /^\d+([.,]\d+)?$/.test(pesoSugerido)
        ? String(kgToLbs(pesoSugerido.replace(',', '.'))) : pesoSugerido,
      done: false,
    }));

    return {
      id: ex.id,
      nombre: ex.nombre || 'Ejercicio',
      grupo: (ex as any).grupo_muscular || ex.grupo_muscular || '',
      suggestedPeso: pesoSugerido,
      suggestedReps: numReps,
      targetRIR: rirRaw || '',
      descanso,
      descansosReales: [],
      series,
      feedback_estimulo: 'good',
      feedback_recuperacion: 'recovered',
      rirPercibido: !isNaN(parseFloat(rirRaw)) ? Math.min(4, Math.max(0, Math.round(parseFloat(rirRaw)))) : 2,
      isFunctional: isFunc,
      video_url: ex.video_url || '',
      image_url: ex.image_url || '',
      gif_url: ex.gif_url || '',
      description: (ex as any).descripcion || (ex as any).description || '',
      block_id: ex.block_id,
      block_rest: ex.block_rest,
      transition_rest: ex.transition_rest,
      block_tag: blockTags[ex.id]
    };
  });

}

export function getWorkoutProgress(exercises: ActiveExercise[], currentIdx: number) {
  const currentExercise = exercises[currentIdx];
  const allSeriesDone = currentExercise?.series.every(s => s.done) ?? false;
  const currentBlock = currentExercise?.block_tag
    ? exercises.filter(exercise => exercise.block_id === currentExercise.block_id)
    : [];
  const nextSetIndex = currentExercise?.series.findIndex(set => !set.done) ?? -1;
  const blockComplete = currentBlock.length > 0 && currentBlock.every(isExerciseFinished);
  const nextPendingIndex = currentBlock.length > 0
    ? getPendingBlockSets(exercises, currentExercise.block_id!).find(set => set.exerciseIndex !== currentIdx)?.exerciseIndex
    : undefined;
  const nextExerciseIndex = nextPendingIndex
    ?? exercises.findIndex((exercise, index) => index > currentIdx && (currentBlock.length === 0 || !isExerciseFinished(exercise)));
  const stepAfterNextSet = !currentBlock.length || nextSetIndex < 0 ? undefined : computeNextExerciseStep(
    exercises.map((exercise, index) => index !== currentIdx ? exercise : {
      ...exercise, series: exercise.series.map((set, setIndex) => setIndex === nextSetIndex ? { ...set, done: true } : set),
    }),
    currentIdx, nextSetIndex,
  );
  const nextBlockExercise = stepAfterNextSet && stepAfterNextSet.nextIdx !== currentIdx ? exercises[stepAfterNextSet.nextIdx] : undefined;

  return {
    currentExercise, currentBlock, allSeriesDone, nextSetIndex, blockComplete,
    nextExerciseIndex, nextBlockExercise,
  };
}
