import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import { discardWorkoutDraft, readWorkoutDraft, watchWorkoutDraft, writeWorkoutDraft } from '../lib/workoutDraft';
import type { WorkoutDraft } from '../lib/workoutDraft';

type Snapshot = Pick<WorkoutDraft, 'currentIdx' | 'exercises' | 'weightUnit' | 'notes' | 'pendingFeedbackIds' | 'rest'>;

export function useWorkoutDraftPersistence(
  ownerId: string, dayIndex: number, initialDraft: WorkoutDraft | null, snapshot: Snapshot,
  restStartedAt: MutableRefObject<WorkoutDraft['restStartedAt']>,
) {
  const operationId = useRef(initialDraft?.operationId);
  const revision = useRef(initialDraft?.revision ?? 0);
  const closed = useRef(false);
  const finalizing = useRef(false);
  const [draftError, setDraftError] = useState<'changed' | 'unavailable' | null>(null);
  const { currentIdx, exercises, weightUnit, notes, pendingFeedbackIds, rest } = snapshot;

  // Commit the snapshot before the page can be closed or replaced by a new app version.
  useLayoutEffect(() => {
    if (closed.current || finalizing.current || !exercises[currentIdx] ||
        (initialDraft && initialDraft.dayIndex !== dayIndex)) return;
    operationId.current ??= crypto.randomUUID();
    const result = writeWorkoutDraft({
      version: 1, ownerId, dayIndex, operationId: operationId.current, revision: revision.current + 1,
      currentIdx, exercises, weightUnit, notes, pendingFeedbackIds, rest, restStartedAt: restStartedAt.current,
    });
    if (result === 'saved') revision.current++;
    setDraftError(result === 'saved' ? null : result);
  }, [ownerId, dayIndex, initialDraft, currentIdx, exercises, weightUnit, notes, pendingFeedbackIds, rest, restStartedAt]);

  useEffect(() => watchWorkoutDraft(ownerId, () => {
    if (!revision.current || closed.current) return;
    const latest = readWorkoutDraft(ownerId);
    if (latest?.operationId !== operationId.current || latest?.revision !== revision.current) {
      setDraftError('changed');
    }
  }), [ownerId]);

  const beginSave = useCallback(() => {
    if (finalizing.current || draftError === 'changed' || !operationId.current) return;
    finalizing.current = true;
    return operationId.current;
  }, [draftError]);

  const isCurrent = useCallback(() => {
    const latest = readWorkoutDraft(ownerId);
    if ((latest && (latest.operationId !== operationId.current || latest.revision !== revision.current)) ||
        (revision.current > 0 && !latest)) {
      setDraftError('changed');
      return false;
    }
    return true;
  }, [ownerId]);

  const clearAfterSave = useCallback((savedOperationId: string) => {
    closed.current = true;
    discardWorkoutDraft(ownerId, savedOperationId);
  }, [ownerId]);

  const endSave = useCallback(() => { finalizing.current = false; }, []);

  const discard = () => {
    if (!operationId.current || !discardWorkoutDraft(ownerId, operationId.current, revision.current)) {
      setDraftError('changed');
      return false;
    }
    closed.current = true;
    return true;
  };

  return { draftError, beginSave, isCurrent, clearAfterSave, endSave, discard };
}
