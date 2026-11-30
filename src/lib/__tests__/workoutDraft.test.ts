// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { discardWorkoutDraft, readOfflineWorkout, readWorkoutDraft, rememberWorkoutOwner, writeWorkoutDraft } from '../workoutDraft';
import type { WorkoutDraft } from '../workoutDraft';

const draft: WorkoutDraft = {
  version: 1, ownerId: 'athlete-a', operationId: 'workout-a', revision: 1,
  dayIndex: 2, currentIdx: 0, notes: '', pendingFeedbackIds: [],
  rest: { type: 'round', seconds: 90, endsAt: Date.now() + 90_000 }, restStartedAt: {},
  weightUnit: 'lbs',
  exercises: [{
    id: 'press', nombre: 'Press', grupo: 'Pecho', descanso: 60, descansosReales: [],
    suggestedPeso: '30', suggestedReps: 8, targetRIR: '2',
    feedback_estimulo: 'good', feedback_recuperacion: 'recovered',
    series: [{ reps: 8, peso: '72.5', done: true }, { reps: 7, peso: '75', done: false }],
  }],
};

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('local workout drafts', () => {
  it('restores the exact snapshot and only shows the draft of the last account while offline', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect(writeWorkoutDraft(draft)).toBe('saved');
    expect(readWorkoutDraft(draft.ownerId)).toEqual(draft);
    expect(readWorkoutDraft('athlete-b')).toBeNull();
    rememberWorkoutOwner(draft.ownerId);
    expect(readOfflineWorkout()).toEqual(draft);
    rememberWorkoutOwner('athlete-b');
    expect(readOfflineWorkout()).toBeNull();
    rememberWorkoutOwner(null);
    expect(readOfflineWorkout()).toBeNull();
    expect(readWorkoutDraft(draft.ownerId)).toEqual(draft);
  });

  it('rejects a stale tab and does not recreate a finished or discarded draft', () => {
    expect(writeWorkoutDraft(draft)).toBe('saved');
    expect(writeWorkoutDraft({ ...draft, revision: 2, notes: 'latest' })).toBe('saved');
    expect(writeWorkoutDraft({ ...draft, revision: 2, notes: 'stale' })).toBe('changed');
    expect(discardWorkoutDraft(draft.ownerId, draft.operationId, 1)).toBe(false);
    expect(readWorkoutDraft(draft.ownerId)?.notes).toBe('latest');
    expect(discardWorkoutDraft(draft.ownerId, draft.operationId, 2)).toBe(true);
    expect(writeWorkoutDraft({ ...draft, revision: 3 })).toBe('changed');
    expect(readWorkoutDraft(draft.ownerId)).toBeNull();
  });

  it('restores duplicate legacy exercise IDs as distinct exercises with their original sets', () => {
    const first = draft.exercises[0];
    const second = { ...first, nombre: 'Remo', series: [{ reps: 10, peso: '25', done: false }] };
    const reserved = { ...first, id: 'ex_2_1' };
    expect(writeWorkoutDraft({ ...draft, currentIdx: 1, exercises: [first, second, reserved] })).toBe('saved');

    const restored = readWorkoutDraft(draft.ownerId);
    expect(restored).toMatchObject({
      currentIdx: 1,
      exercises: [first, { ...second, id: 'ex_2_1_1' }, reserved],
    });
    expect(readWorkoutDraft(draft.ownerId)).toEqual(restored);
  });
});
