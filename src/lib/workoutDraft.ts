import type { RecoveryFeedback, StimulusFeedback } from '../types/database.types';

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
  feedback_estimulo?: StimulusFeedback;
  feedback_recuperacion?: RecoveryFeedback;
  feedbackRecorded?: true;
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

// Keep the per-owner key so drafts saved before the update remain discoverable.
const draftKey = (ownerId: string) => `evolution:workout-draft:v1:${ownerId}`;
const baseKey = (ownerId: string, id: string) => `evolution:workout-draft:base:${ownerId}:${id}`;
const lastOwnerKey = 'evolution:workout-last-owner';

type ExerciseField = keyof ActiveExercise;
type ExerciseEntry = number | [number, Partial<ActiveExercise>, ExerciseField[]?] | [null, ActiveExercise];
type CompactDraft = Omit<WorkoutDraft, 'version' | 'exercises'> & {
  version: 2;
  baseId: string;
  entries: ExerciseEntry[];
};
type StoredDraft = WorkoutDraft | CompactDraft;
type DraftReader = Pick<Storage, 'getItem'>;

function storedDraft(raw: string | null, ownerId: string): StoredDraft | null {
  try {
    const value: StoredDraft | null = JSON.parse(raw ?? 'null');
    if (value?.ownerId !== ownerId || typeof value.operationId !== 'string' || !Number.isInteger(value.revision)) return null;
    if (value.version === 1) return value;
    if (value.version === 2 && typeof value.baseId === 'string' && Array.isArray(value.entries)) return value;
  } catch { /* Corrupted storage is treated as a missing draft. */ }
  return null;
}

function readBase(storage: DraftReader, ownerId: string, id: string): ActiveExercise[] | null {
  const value: unknown = JSON.parse(storage.getItem(baseKey(ownerId, id)) ?? 'null');
  return Array.isArray(value) ? value : null;
}

function expandDraft(stored: StoredDraft | null, storage: DraftReader): WorkoutDraft | null {
  if (stored?.version !== 2) return stored;
  const { baseId, entries, ...metadata } = stored;
  const base = readBase(storage, stored.ownerId, baseId);
  if (!base) return null;
  const exercises = entries.map(entry => {
    if (typeof entry === 'number') return base[entry];
    const [index, changed, removed] = entry;
    if (index === null) return changed;
    if (!base[index]) throw new Error('Missing workout exercise');
    const exercise = { ...base[index], ...changed };
    for (const key of removed ?? []) delete (exercise as Partial<ActiveExercise>)[key];
    return exercise;
  });
  return { ...metadata, version: 1, exercises };
}

function compactExercises(exercises: ActiveExercise[], base: ActiveExercise[], indexById: Map<string, number>): ExerciseEntry[] {
  return exercises.map(exercise => {
    const index = indexById.get(exercise.id);
    if (index === undefined) return [null, exercise];
    const original = base[index];
    if (exercise === original) return index;

    const changed = Object.entries(exercise).filter(([key, value]) => value !== undefined && value !== original[key as ExerciseField]);
    const removed = (Object.keys(original) as ExerciseField[]).filter(key => original[key] !== undefined && exercise[key] === undefined);
    if (!changed.length && !removed.length) return index;
    const entry: ExerciseEntry = [index, Object.fromEntries(changed)];
    if (removed.length) entry[2] = removed;
    return entry;
  });
}

// The exercise baseline rarely changes. Only the small checkpoint is replaced
// on every tap. The checkpoint is committed in a single synchronous write.
let cachedBase: { key: string; exercises: ActiveExercise[]; indexById: Map<string, number> } | undefined;

function cacheBase(key: string, exercises: ActiveExercise[]) {
  return { key, exercises, indexById: new Map(exercises.map((exercise, index) => [exercise.id, index])) };
}

function removeBase(key: string) {
  if (cachedBase?.key === key) cachedBase = undefined;
  try { localStorage.removeItem(key); } catch { /* The checkpoint already determines whether the workout exists. */ }
}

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

export function readWorkoutDraft(ownerId: string | undefined, storage?: DraftReader): WorkoutDraft | null {
  if (!ownerId) return null;
  try {
    const reader = storage ?? localStorage;
    const draft = expandDraft(storedDraft(reader.getItem(draftKey(ownerId)), ownerId), reader);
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
    ) {
      const exercises = ensureUniqueWorkoutExerciseIds(draft.exercises, draft.dayIndex).map(exercise => {
        if (exercise.feedbackRecorded) return exercise;
        // The former defaults were stored even when the athlete never tapped an option.
        const { feedback_estimulo, feedback_recuperacion, ...rest } = exercise;
        return {
          ...rest,
          ...(feedback_estimulo && feedback_estimulo !== 'good' ? { feedback_estimulo } : {}),
          ...(feedback_recuperacion && feedback_recuperacion !== 'recovered' ? { feedback_recuperacion } : {}),
        };
      });
      return { ...draft, exercises };
    }
  } catch { /* A missing or damaged draft must not block starting a workout. */ }
  return null;
}

export function writeWorkoutDraft(draft: WorkoutDraft): 'saved' | 'changed' | 'unavailable' {
  const { ownerId, exercises, ...metadata } = draft;
  const key = draftKey(ownerId);
  let newBaseKey: string | undefined;
  try {
    const previous = localStorage.getItem(key);
    const current = storedDraft(previous, ownerId);
    const matches = draft.revision === 1
      ? !current || !readWorkoutDraft(ownerId)
      : current?.operationId === draft.operationId && current.revision === draft.revision - 1;
    if (!matches) return 'changed';

    const baseId = current?.version === 2 && draft.revision > 1 ? current.baseId : crypto.randomUUID();
    const exerciseKey = baseKey(ownerId, baseId);
    let entries: ExerciseEntry[];
    if (current?.version === 2 && draft.revision > 1) {
      if (cachedBase?.key !== exerciseKey) {
        const base = readBase(localStorage, ownerId, baseId);
        if (!base) return 'changed';
        cachedBase = cacheBase(exerciseKey, base);
      }
      entries = compactExercises(exercises, cachedBase.exercises, cachedBase.indexById);
    } else {
      const base = ensureUniqueWorkoutExerciseIds(exercises, draft.dayIndex)
        .map((exercise, index) => exercise.id === exercises[index].id ? exercises[index] : exercise);
      localStorage.setItem(exerciseKey, JSON.stringify(base));
      newBaseKey = exerciseKey;
      cachedBase = cacheBase(exerciseKey, base);
      entries = exercises.map((_, index) => index);
    }

    const checkpoint: CompactDraft = { ...metadata, ownerId, version: 2, baseId, entries };
    const encoded = JSON.stringify(checkpoint);
    // A migration/first write may have created a baseline since the revision check.
    if (localStorage.getItem(key) !== previous) {
      if (newBaseKey) removeBase(newBaseKey);
      return 'changed';
    }
    localStorage.setItem(key, encoded);
    if (current?.version === 2 && current.baseId !== baseId) removeBase(baseKey(ownerId, current.baseId));
    return 'saved';
  } catch {
    if (newBaseKey) removeBase(newBaseKey);
    return 'unavailable';
  }
}

export function discardWorkoutDraft(ownerId: string, operationId: string, revision?: number): boolean {
  try {
    const current = storedDraft(localStorage.getItem(draftKey(ownerId)), ownerId);
    if (current && (current.operationId !== operationId || (revision !== undefined && current.revision !== revision))) return false;
    localStorage.removeItem(draftKey(ownerId));
    if (current?.version === 2) removeBase(baseKey(ownerId, current.baseId));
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
