import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { computeNextExerciseStep } from '../lib/exerciseBlockUtils';
import { kgToLbs, lbsToKg } from '../lib/exerciseUtils';
import type { ActiveExercise, SeriesEntry, WorkoutDraft, WorkoutRest } from '../lib/workoutDraft';

export type WorkoutSeriesField = 'peso' | 'reps';
type WeightUnit = WorkoutDraft['weightUnit'];

interface Options {
  initialDraft: WorkoutDraft | null;
  exercises: ActiveExercise[];
  setExercises: Dispatch<SetStateAction<ActiveExercise[]>>;
  currentIdx: number;
  advance: (index: number) => void;
  recordSetFinished: (exerciseId: string) => number;
  startRest: (seconds: number, type: WorkoutRest['type']) => void;
}

function replaceSet(
  exercises: ActiveExercise[], exerciseIndex: number, setIndex: number, value: SeriesEntry, elapsed = 0,
) {
  const exercise = exercises[exerciseIndex];
  const series = [...exercise.series];
  series[setIndex] = value;
  const updated = [...exercises];
  updated[exerciseIndex] = {
    ...exercise,
    series,
    ...(elapsed > 0 && { descansosReales: [...(exercise.descansosReales || []), elapsed] }),
  };
  return updated;
}

function setCompletion(set: SeriesEntry, exercise: ActiveExercise, done: boolean, unit: WeightUnit): SeriesEntry {
  const updated = { ...set, done };
  if (done) {
    if (!set.peso && exercise.suggestedPeso) {
      updated.peso = unit === 'lbs' ? String(kgToLbs(exercise.suggestedPeso)) : exercise.suggestedPeso;
    }
    if (!set.reps && exercise.suggestedReps) updated.reps = exercise.suggestedReps;
  }
  return updated;
}

export function useWorkoutSeries({ initialDraft, exercises, setExercises, currentIdx, advance, recordSetFinished, startRest }: Options) {
  const [weightUnit, setWeightUnit] = useState<WeightUnit>(() => {
    if (initialDraft) return initialDraft.weightUnit;
    try {
      return localStorage.getItem('active_session_weight_unit') === 'lbs' ? 'lbs' : 'kg';
    } catch {
      return 'kg';
    }
  });
  const [pendingFeedbackIds, setPendingFeedbackIds] = useState(initialDraft?.pendingFeedbackIds ?? []);

  // Stable row handlers use the committed workout so editing one set does not redraw its siblings.
  const latest = useRef({ exercises, currentIdx, weightUnit });
  useLayoutEffect(() => {
    latest.current = { exercises, currentIdx, weightUnit };
  }, [exercises, currentIdx, weightUnit]);

  const handleToggleWeightUnit = (unit: WeightUnit) => {
    if (unit === weightUnit) return;
    const convert = unit === 'lbs' ? kgToLbs : lbsToKg;
    setExercises(previous => previous.map(exercise => ({
      ...exercise,
      series: exercise.series.map(set => {
        const raw = String(set.peso ?? '').trim();
        return /^\d+([.,]\d+)?$/.test(raw) && parseFloat(raw.replace(',', '.')) > 0
          ? { ...set, peso: String(convert(raw.replace(',', '.'))) } : set;
      }),
    })));
    setWeightUnit(unit);
    try { localStorage.setItem('active_session_weight_unit', unit); } catch {}
  };

  const handleSeriesFieldChange = useCallback((exerciseId: string, setIndex: number, field: WorkoutSeriesField, value: string) => {
    setExercises(previous => {
      const index = previous.findIndex(exercise => exercise.id === exerciseId);
      const set = previous[index]?.series[setIndex];
      if (!set) return previous;
      if (field === 'peso') return set.peso === value ? previous : replaceSet(previous, index, setIndex, { ...set, peso: value });
      const parsed = parseInt(value, 10);
      const reps = Number.isNaN(parsed) ? '' : parsed;
      return set.reps === reps ? previous : replaceSet(previous, index, setIndex, { ...set, reps });
    });
  }, [setExercises]);

  const handleSeriesDone = useCallback((exerciseId: string, setIndex: number) => {
    const snapshot = latest.current;
    const index = snapshot.exercises.findIndex(exercise => exercise.id === exerciseId);
    const exercise = snapshot.exercises[index];
    const set = exercise?.series[setIndex];
    if (!set) return;

    const done = !set.done;
    const elapsed = done ? recordSetFinished(exerciseId) : 0;
    const updated = replaceSet(snapshot.exercises, index, setIndex, setCompletion(set, exercise, done, snapshot.weightUnit), elapsed);
    setExercises(previous => {
      if (previous === snapshot.exercises) return updated;
      const currentIndex = previous.findIndex(item => item.id === exerciseId);
      const current = previous[currentIndex];
      const currentSet = current?.series[setIndex];
      return currentSet
        ? replaceSet(previous, currentIndex, setIndex, setCompletion(currentSet, current, done, snapshot.weightUnit), elapsed)
        : previous;
    });

    if (!done) {
      setPendingFeedbackIds(previous => previous.includes(exerciseId) ? previous.filter(id => id !== exerciseId) : previous);
      return;
    }

    const step = computeNextExerciseStep(updated, index, setIndex);
    startRest(step.timerSeconds, step.timerType);
    if (exercise.block_id && step.nextIdx !== index && updated[index].series.every(item => item.done)) {
      setPendingFeedbackIds(previous => previous.includes(exerciseId) ? previous : [...previous, exerciseId]);
    }
    if (step.nextIdx !== snapshot.currentIdx) advance(step.nextIdx);
  }, [advance, recordSetFinished, setExercises, startRest]);

  return { weightUnit, pendingFeedbackIds, setPendingFeedbackIds, handleToggleWeightUnit, handleSeriesFieldChange, handleSeriesDone };
}
