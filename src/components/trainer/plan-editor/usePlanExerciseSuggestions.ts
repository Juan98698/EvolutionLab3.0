import { useMemo, useState } from 'react';
import { normalizeSearchText } from '../../../lib/exerciseSearch';
import { normalizeMuscleGroup } from '../../../lib/planEditing';
import { supabase } from '../../../lib/supabaseClient';
import type { EjercicioGlobal, Exercise, TrainingDay } from '../../../types/database.types';

type ExerciseDetails = Pick<EjercicioGlobal, 'categoria' | 'subcategoria_funcional' | 'tipo_metrica' | 'musculos_secundarios'>;
type LibraryEntry = ExerciseDetails & {
  nombre?: string;
  imageData?: string;
  gifData?: string;
  videoUrl?: string;
  description?: string;
  nombreOriginal?: string;
  grupoMuscular?: string;
  image_url?: string;
  gif_url?: string;
  video_url?: string;
  nombre_original?: string;
  grupo_muscular?: string;
};
type Library = Record<string, LibraryEntry>;
type LegacyExercise = Exercise & ExerciseDetails & { name?: string; imageData?: string; gifData?: string; videoUrl?: string };

const catalogColumns = 'id, nombre, grupo_muscular, imagen_url, video_url, descripcion, gif_url, categoria, subcategoria_funcional, tipo_metrica, musculos_secundarios';
const libraryKey = (owner: string) => `evolution_exercise_library_${owner}`;

function readLibrary(owner: string): Library {
  try {
    const saved = JSON.parse(localStorage.getItem(libraryKey(owner)) || '{}');
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  } catch { return {}; }
}

function addPlanExercises(library: Library, days: TrainingDay[]): Library {
  const updated = { ...library };
  for (const day of days) {
    if (!Array.isArray(day?.exercises)) continue;
    for (const exercise of day.exercises as LegacyExercise[]) {
      const name = exercise?.nombre || exercise?.name;
      if (typeof name !== 'string') continue;
      const nombre = name.trim();
      if (!nombre) continue;
      const key = nombre.toLowerCase();
      const known = Object.prototype.hasOwnProperty.call(updated, key) ? updated[key] : undefined;
      const fields = {
        nombre,
        imageData: exercise.image_url || exercise.imageData,
        gifData: exercise.gif_url || exercise.gifData,
        videoUrl: exercise.video_url || exercise.videoUrl,
        description: exercise.description,
        nombreOriginal: exercise.nombre_original,
        grupoMuscular: exercise.grupo_muscular ? normalizeMuscleGroup(exercise.grupo_muscular) : undefined,
        categoria: exercise.categoria,
        subcategoria_funcional: exercise.subcategoria_funcional,
        tipo_metrica: exercise.tipo_metrica,
        musculos_secundarios: exercise.musculos_secundarios,
      };
      Object.defineProperty(updated, key, { enumerable: true, configurable: true, writable: true,
        value: { ...known, ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value != null && value !== '')) } });
    }
  }
  return updated;
}

export function rememberPlanExercises(owner: string, days: TrainingDay[]) {
  try { localStorage.setItem(libraryKey(owner), JSON.stringify(addPlanExercises(readLibrary(owner), days))); }
  catch { /* The plan itself has already been saved. */ }
}

// Keep only the current trainer's requests and results so editor remounts can reuse them.
let current: { owner: string; catalog?: Promise<EjercicioGlobal[]>; history?: Promise<Library> } | undefined;

function forTrainer(owner: string) {
  if (current?.owner !== owner) current = { owner };
  return current;
}

function loadCatalog(owner: string, refresh = false) {
  const cached = forTrainer(owner);
  if (!refresh && cached.catalog) return cached.catalog;
  const request = Promise.resolve(supabase.from('ejercicios_globales').select(catalogColumns).order('nombre'))
    .then(({ data, error }) => {
      if (error) throw error;
      return ((data || []) as EjercicioGlobal[]).map(exercise => ({ ...exercise, grupo_muscular: normalizeMuscleGroup(exercise.grupo_muscular) }));
    });
  cached.catalog = request;
  void request.catch(() => { if (cached.catalog === request) cached.catalog = undefined; });
  return request;
}

function loadHistory(owner: string) {
  const cached = forTrainer(owner);
  if (cached.history) return cached.history;
  const request = Promise.resolve(supabase.from('planes').select('datos_plan').eq('creador_id', owner))
    .then(({ data, error }) => {
      if (error) throw error;
      const days = (data || []).flatMap(row => Array.isArray(row.datos_plan?.trainingDays) ? row.datos_plan.trainingDays : []);
      return addPlanExercises({}, days);
    });
  cached.history = request;
  void request.catch(() => { if (cached.history === request) cached.history = undefined; });
  return request;
}

const emptyLibrary: Library = {};
const emptyCatalog: EjercicioGlobal[] = [];

export function usePlanExerciseSuggestions(owner: string) {
  const [sources, setSources] = useState<{ owner: string; local: Library; history: Library; catalog: EjercicioGlobal[]; loading: boolean }>();
  const active = sources?.owner === owner ? sources : undefined;
  const local = active?.local ?? emptyLibrary;
  const history = active?.history ?? emptyLibrary;
  const catalog = active?.catalog ?? emptyCatalog;
  const library = useMemo(() => ({ ...history, ...local }), [history, local]);
  const suggestions = useMemo(() => {
    const officialNames = new Set(catalog.map(exercise => normalizeSearchText(exercise.nombre)));
    const saved = Object.entries(library).flatMap(([key, exercise]): EjercicioGlobal[] => {
      if (!exercise || officialNames.has(normalizeSearchText(key))) return [];
      return [{ id: `saved:${key}`, nombre: exercise.nombre || key, grupo_muscular: exercise.grupoMuscular || '',
        descripcion: exercise.description, imagen_url: exercise.imageData }];
    });
    return [...catalog, ...saved];
  }, [catalog, library]);

  function openSuggestions(days: TrainingDay[]) {
    const saved = addPlanExercises(readLibrary(owner), days);
    setSources(previous => previous?.owner === owner
      ? { ...previous, local: saved, loading: true }
      : { owner, local: saved, history: emptyLibrary, catalog: emptyCatalog, loading: true });

    const request = loadCatalog(owner);
    void request.then(catalog => {
      if (current?.owner !== owner || current.catalog !== request) return;
      setSources(previous => previous?.owner === owner ? { ...previous, catalog, loading: false } : previous);
    }, () => {
      if (current?.owner !== owner || (current.catalog && current.catalog !== request)) return;
      setSources(previous => previous?.owner === owner ? { ...previous, loading: false } : previous);
    });

    if (owner !== 'default') void loadHistory(owner).then(history => {
      setSources(previous => previous?.owner === owner ? { ...previous, history } : previous);
    }, () => { /* Existing suggestions remain usable and the next focus can retry. */ });
  }

  async function refreshCatalog() {
    if (!active) {
      forTrainer(owner).catalog = undefined;
      return;
    }
    const request = loadCatalog(owner, true);
    try {
      const catalog = await request;
      if (current?.owner === owner && current.catalog === request) {
        setSources(previous => previous?.owner === owner ? { ...previous, catalog, loading: false } : previous);
      }
    } catch {
      if (current?.owner === owner && !current.catalog) {
        setSources(previous => previous?.owner === owner ? { ...previous, loading: false } : previous);
      }
    }
  }

  return { catalog, suggestions, library: active ? library : undefined, openSuggestions, refreshCatalog, loadingCatalog: active?.loading ?? false };
}

export { readLibrary as readPlanExerciseLibrary };
