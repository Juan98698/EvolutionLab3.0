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
    series: [{ reps: 8, peso: '72.5', done: true }, { reps: 7, peso: '75', done: false }],
  }],
};

const key = `evolution:workout-draft:v1:${draft.ownerId}`;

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
    expect(localStorage.length).toBe(0);
    expect(writeWorkoutDraft({ ...draft, revision: 3 })).toBe('changed');
    expect(readWorkoutDraft(draft.ownerId)).toBeNull();
  });

  it('keeps the exercise baseline and atomically saves a small checkpoint with the exact block order and sets', () => {
    const press = { ...draft.exercises[0], description: 'Mantén el control durante toda la serie. '.repeat(80),
      block_id: 'pair', block_rest: 90, transition_rest: 8, block_tag: 'A1' };
    const row = { ...press, id: 'row', nombre: 'Remo', block_tag: 'A2' };
    const standalone = { ...press, id: 'pull', nombre: 'Jalón' };
    const initial = { ...draft, exercises: [press, row, standalone] };
    expect(writeWorkoutDraft(initial)).toBe('saved');

    const { baseId } = JSON.parse(localStorage.getItem(key)!);
    const baseKey = `evolution:workout-draft:base:${draft.ownerId}:${baseId}`;
    const baseline = localStorage.getItem(baseKey);
    const saved = vi.spyOn(localStorage, 'setItem');
    const next: WorkoutDraft = {
      ...initial,
      revision: 2,
      currentIdx: 1,
      exercises: [row, {
        ...press, series: [{ reps: 9, peso: '82.5', done: true }, press.series[1]], descansosReales: [42],
        feedback_estimulo: 'good', feedback_recuperacion: 'recovered', feedbackRecorded: true,
      },
        { ...standalone, block_id: undefined, block_rest: undefined, transition_rest: undefined, block_tag: undefined }],
      pendingFeedbackIds: [row.id],
      restStartedAt: { [row.id]: 1_722_000 },
    };
    expect(writeWorkoutDraft(next)).toBe('saved');
    expect(saved.mock.calls.map(([storageKey]) => storageKey)).toEqual([key]);
    expect(localStorage.getItem(baseKey)).toBe(baseline);
    expect(localStorage.getItem(key)!.length).toBeLessThan(JSON.stringify(next).length / 5);
    expect(readWorkoutDraft(draft.ownerId)).toEqual(JSON.parse(JSON.stringify(next)));
    expect(readWorkoutDraft(draft.ownerId)?.exercises[2]).not.toHaveProperty('block_id');
  });

  it('reads an existing v1 draft and leaves it intact if writing the new checkpoint fails', () => {
    localStorage.setItem(key, JSON.stringify(draft));
    expect(readWorkoutDraft(draft.ownerId)).toEqual(draft);
    const setItem = localStorage.setItem.bind(localStorage);
    const saved = vi.spyOn(localStorage, 'setItem').mockImplementation((storageKey, value) => {
      if (storageKey === key) throw new DOMException('Quota exceeded', 'QuotaExceededError');
      setItem(storageKey, value);
    });
    const next = { ...draft, revision: 2, notes: 'Conserva mi sesión' };
    expect(writeWorkoutDraft(next)).toBe('unavailable');
    expect(localStorage.length).toBe(1);
    expect(readWorkoutDraft(draft.ownerId)).toEqual(draft);
    saved.mockRestore();
    expect(writeWorkoutDraft(next)).toBe('saved');
    expect(readWorkoutDraft(draft.ownerId)).toEqual(next);
    expect(writeWorkoutDraft({ ...next, notes: 'pestaña anterior' })).toBe('changed');
  });

  it('strips ambiguous old defaults while preserving the workout and explicitly unusual responses', () => {
    const [exercise] = draft.exercises;
    localStorage.setItem(key, JSON.stringify({
      ...draft,
      exercises: [
        { ...exercise, feedback_estimulo: 'good', feedback_recuperacion: 'recovered' },
        { ...exercise, id: 'row', feedback_estimulo: 'extreme', feedback_recuperacion: 'sore' },
      ],
    }));
    const restored = readWorkoutDraft(draft.ownerId);
    expect(restored?.exercises[0]).toEqual(exercise);
    expect(restored?.exercises[1]).toMatchObject({ feedback_estimulo: 'extreme', feedback_recuperacion: 'sore' });
    expect(restored?.rest).toEqual(draft.rest);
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
