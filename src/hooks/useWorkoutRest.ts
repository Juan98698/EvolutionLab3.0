import { useCallback, useRef, useState } from 'react';
import type { WorkoutDraft, WorkoutRest } from '../lib/workoutDraft';
import { playRestTimerStartAlert } from '../lib/workoutRestAlerts';

export function useWorkoutRest(initialDraft: WorkoutDraft | null) {
  const [rest, setRest] = useState<WorkoutRest | null>(() =>
    initialDraft?.rest && initialDraft.rest.endsAt > Date.now() ? initialDraft.rest : null,
  );
  const restStartedAt = useRef(initialDraft?.restStartedAt ?? {});

  const recordSetFinished = useCallback((exerciseId: string) => {
    const now = Date.now();
    const startedAt = restStartedAt.current[exerciseId];
    restStartedAt.current[exerciseId] = now;
    return startedAt ? Math.max(0, Math.round((now - startedAt) / 1000)) : 0;
  }, []);

  const startRest = useCallback((seconds: number, type: WorkoutRest['type']) => {
    setRest(seconds > 0 ? { type, seconds, endsAt: Date.now() + seconds * 1000 } : null);
    playRestTimerStartAlert(type);
  }, []);

  const clearRest = useCallback(() => setRest(null), []);

  return { rest, restStartedAt, recordSetFinished, startRest, clearRest };
}
