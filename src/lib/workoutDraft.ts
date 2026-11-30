export interface SeriesEntry {
  reps: number | string;
  peso: string;
  done: boolean;
}

export interface ActiveExercise {
  id: string;
  nombre: string;
  grupo: string;
  suggestedPeso: string;
  suggestedReps: number;
  targetRIR: string;
  descanso: number;
  descansosReales: number[];
  series: SeriesEntry[];
  feedback_estimulo: 'none' | 'good' | 'extreme';
  feedback_recuperacion: 'recovered' | 'just_in_time' | 'sore';
  rirPercibido?: number;
  isFunctional?: boolean;
  video_url?: string;
  image_url?: string;
  gif_url?: string;
  description?: string;
  block_id?: string;
  block_rest?: number;
  transition_rest?: number;
  block_tag?: string;
}

export interface WorkoutRest {
  type: 'transition' | 'round' | 'standard';
  seconds: number;
  endsAt: number;
}

export interface WorkoutDraft {
  version: 1;
  ownerId: string;
  operationId: string;
  revision: number;
  dayIndex: number;
  currentIdx: number;
  exercises: ActiveExercise[];
  weightUnit: 'kg' | 'lbs';
  notes: string;
  pendingFeedbackIds: string[];
  rest: WorkoutRest | null;
  restStartedAt: Record<string, number>;
}

const draftKey = (ownerId: string) => `evolution:workout-draft:v1:${ownerId}`;
const lastOwnerKey = 'evolution:workout-last-owner';

// A repeated exercise in a plan still needs its own sets and selection in the workout.
export function ensureUniqueWorkoutExerciseIds<T extends { id?: string }>(exercises: T[], dayIndex: number): (T & { id: string })[] {
  const reserved = new Set(exercises.map(exercise => exercise.id));
  const seen = new Set<string>();
  return exercises.map((exercise, index) => {
    if (exercise.id?.trim() && !seen.has(exercise.id)) {
      seen.add(exercise.id);
      return { ...exercise, id: exercise.id };
    }
    const prefix = `ex_${dayIndex}_${index}`;
    let id = prefix;
    for (let suffix = 1; reserved.has(id) || seen.has(id); suffix++) id = `${prefix}_${suffix}`;
    seen.add(id);
    return { ...exercise, id };
  });
}

export function readWorkoutDraft(ownerId: string | undefined): WorkoutDraft | null {
  if (!ownerId) return null;
  try {
    const draft: WorkoutDraft | null = JSON.parse(localStorage.getItem(draftKey(ownerId)) ?? 'null');
    if (
      draft?.version === 1 && draft.ownerId === ownerId && typeof draft.operationId === 'string' &&
      Number.isInteger(draft.revision) && Number.isInteger(draft.dayIndex) && draft.dayIndex >= 0 &&
      Number.isInteger(draft.currentIdx) && Array.isArray(draft.exercises) && draft.exercises[draft.currentIdx] &&
      draft.exercises.every(exercise => exercise && typeof exercise.id === 'string' &&
        typeof exercise.nombre === 'string' && Array.isArray(exercise.series) && exercise.series.length > 0 &&
        exercise.series.every(series => series && typeof series.peso === 'string' &&
          (typeof series.reps === 'number' || typeof series.reps === 'string') && typeof series.done === 'boolean')) &&
      (draft.weightUnit === 'kg' || draft.weightUnit === 'lbs') &&
      typeof draft.notes === 'string' && Array.isArray(draft.pendingFeedbackIds) &&
      draft.restStartedAt && typeof draft.restStartedAt === 'object' &&
      (draft.rest === null || draft.rest && Number.isFinite(draft.rest.endsAt) && draft.rest.seconds > 0 &&
        ['standard', 'transition', 'round'].includes(draft.rest.type))
    ) return { ...draft, exercises: ensureUniqueWorkoutExerciseIds(draft.exercises, draft.dayIndex) };
  } catch { /* A missing or damaged draft must not block starting a workout. */ }
  return null;
}

export function writeWorkoutDraft(draft: WorkoutDraft): 'saved' | 'changed' | 'unavailable' {
  try {
    const current = readWorkoutDraft(draft.ownerId);
    const matches = draft.revision === 1
      ? !current
      : current?.operationId === draft.operationId && current.revision === draft.revision - 1;
    if (!matches) return 'changed';
    localStorage.setItem(draftKey(draft.ownerId), JSON.stringify(draft));
    return 'saved';
  } catch {
    return 'unavailable';
  }
}

export function discardWorkoutDraft(ownerId: string, operationId: string, revision?: number): boolean {
  try {
    const current = readWorkoutDraft(ownerId);
    if (current && (current.operationId !== operationId || (revision !== undefined && current.revision !== revision))) return false;
    localStorage.removeItem(draftKey(ownerId));
    return true;
  } catch {
    return false;
  }
}

export function rememberWorkoutOwner(ownerId: string | null): void {
  try {
    if (ownerId) localStorage.setItem(lastOwnerKey, ownerId);
    else localStorage.removeItem(lastOwnerKey);
  } catch { /* Storage can be disabled by the browser. */ }
}

/** Grants access only to the existing local workout, never to account routes or APIs. */
export function readOfflineWorkout(): WorkoutDraft | null {
  if (navigator.onLine) return null;
  try {
    return readWorkoutDraft(localStorage.getItem(lastOwnerKey) ?? undefined);
  } catch {
    return null;
  }
}

export function watchWorkoutDraft(ownerId: string, onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === draftKey(ownerId) || event.key === lastOwnerKey || event.key === null) onChange();
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}
