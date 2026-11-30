import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ActiveExercise } from '../lib/workoutDraft';
import { getWorkoutProgress } from '../lib/workoutProgress';

export function useWorkoutNavigation(exercises: ActiveExercise[], initialIndex: number, clearRest: () => void) {
  const [currentIdx, setCurrentIdx] = useState(initialIndex);
  const exerciseHeadingRef = useRef<HTMLHeadingElement>(null);
  const revealExercise = useRef(false);
  const progress = useMemo(() => getWorkoutProgress(exercises, currentIdx), [exercises, currentIdx]);

  useEffect(() => {
    if (!revealExercise.current) return;
    revealExercise.current = false;
    exerciseHeadingRef.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [currentIdx]);

  const advance = useCallback((nextIndex: number) => {
    revealExercise.current = true;
    setCurrentIdx(nextIndex);
  }, []);

  const handleNext = () => {
    if (progress.nextExerciseIndex < 0) return;
    advance(progress.nextExerciseIndex);
    clearRest();
  };

  const handlePrev = () => {
    if (currentIdx === 0) return;
    advance(currentIdx - 1);
    clearRest();
  };

  return {
    ...progress,
    currentIdx,
    setCurrentIdx,
    exerciseHeadingRef,
    advance,
    isFirst: currentIdx === 0,
    isLast: progress.nextExerciseIndex < 0,
    handlePrev,
    handleNext,
  };
}
