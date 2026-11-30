/**
 * athleteTemplates.ts
 *
 * Módulo de almacenamiento y conversión de plantillas personales para atletas independientes.
 * Permite guardar, cargar y eliminar plantillas personalizadas en LocalStorage,
 * desacoplado del RLS de entrenadores, ofreciendo paridad real en QuickStartPlanner.tsx.
 */

import type { TrainingDay, Exercise } from '../types/database.types';
import { generateBlockUUID } from './exerciseBlockUtils';

export interface LocalExercise extends Omit<Exercise, 'grupo_muscular' | 'variables'> {
  grupoMuscular: string;
  variables?: Record<string, string>;
}

export interface LocalDay {
  id: string;
  name: string;
  exercises: LocalExercise[];
}

export interface AthleteTemplate {
  id: string;
  athlete_id: string;
  nombre: string;
  descripcion?: string | null;
  dias_semana: number;
  days: LocalDay[];
  created_at: string;
  updated_at: string;
}

const generateShortId = (): string => Math.random().toString(36).substring(2, 11);

export function cloneTemplateDays(days: LocalDay[]): LocalDay[] {
  return days.map(day => {
    const blocks = new Map<string, string>();
    return {
      ...day,
      id: `day_${generateShortId()}`,
      exercises: day.exercises.map(exercise => {
        let blockId: string | undefined;
        if (exercise.block_id) {
          blockId = blocks.get(exercise.block_id) || generateBlockUUID();
          blocks.set(exercise.block_id, blockId);
        }
        return {
          ...exercise,
          id: `ex_${generateShortId()}`,
          variables: { ...exercise.variables },
          block_id: blockId,
        };
      }),
    };
  });
}

function getLocalStorageKey(athleteId: string): string {
  return `evolution_athlete_templates_${athleteId || 'default'}`;
}

/**
 * Convierte un arreglo de LocalDay (usado en QuickStartPlanner) a TrainingDay (estándar DB)
 */
export function convertLocalDaysToTrainingDays(localDays: LocalDay[]): TrainingDay[] {
  return localDays.map(day => ({
    id: day.id || `day_${generateShortId()}`,
    name: day.name,
    exercises: (day.exercises || []).map(({ grupoMuscular, variables, ...ex }) => ({
      ...ex,
      id: ex.id || `ex_${generateShortId()}`,
      grupo_muscular: grupoMuscular,
      variables: variables || {},
    })),
  }));
}

/**
 * Convierte un arreglo de TrainingDay (estándar DB) a LocalDay (QuickStartPlanner)
 */
export function convertTrainingDaysToLocalDays(trainingDays: TrainingDay[]): LocalDay[] {
  return trainingDays.map(day => ({
    id: day.id || `day_${generateShortId()}`,
    name: day.name,
    exercises: (day.exercises || []).map(exercise => {
      const { grupo_muscular, name, muscle_group, ...ex } = exercise as Exercise & { name?: string; muscle_group?: string };
      return {
        ...ex,
        id: ex.id || `ex_${generateShortId()}`,
        nombre: ex.nombre || name || '',
        grupoMuscular: grupo_muscular || muscle_group || '',
        variables: ex.variables || {},
      };
    }),
  }));
}

/**
 * Obtiene todas las plantillas guardadas por el atleta desde LocalStorage
 */
export function getAthleteTemplates(athleteId: string): AthleteTemplate[] {
  try {
    const raw = localStorage.getItem(getLocalStorageKey(athleteId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.warn('[AthleteTemplates] Error al leer plantillas del atleta:', err);
    return [];
  }
}

/**
 * Guarda una plantilla personal del atleta en LocalStorage
 */
export function saveAthleteTemplate(params: {
  id?: string;
  athlete_id: string;
  nombre: string;
  descripcion?: string | null;
  days: LocalDay[];
}): AthleteTemplate | null {
  const now = new Date().toISOString();
  const templateId = params.id || `ath_tpl_${generateShortId()}_${Date.now()}`;

  const template: AthleteTemplate = {
    id: templateId,
    athlete_id: params.athlete_id,
    nombre: params.nombre.trim(),
    descripcion: params.descripcion ? params.descripcion.trim() : null,
    dias_semana: params.days.length,
    days: params.days,
    created_at: now,
    updated_at: now
  };

  const current = getAthleteTemplates(params.athlete_id);
  const index = current.findIndex(t => t.id === templateId);
  let updated: AthleteTemplate[];

  if (index >= 0) {
    updated = [...current];
    updated[index] = { ...template, created_at: current[index].created_at || now };
  } else {
    updated = [template, ...current];
  }

  try {
    localStorage.setItem(getLocalStorageKey(params.athlete_id), JSON.stringify(updated));
  } catch (err) {
    // localStorage.setItem puede fallar de verdad (cuota excedida, modo privado en iOS/Safari).
    // Si eso pasa, NO hay que reportar éxito: el atleta no tiene respaldo en la nube, así que
    // un "guardado" que en realidad no persistió nada es peor que un error visible -- se
    // pierde el plan en silencio y recién se nota cuando vuelve a entrar.
    console.warn('[AthleteTemplates] Error al guardar plantilla del atleta:', err);
    return null;
  }

  return template;
}

/**
 * Elimina una plantilla personal del atleta
 */
export function deleteAthleteTemplate(athleteId: string, templateId: string): boolean {
  try {
    const current = getAthleteTemplates(athleteId);
    const filtered = current.filter(t => t.id !== templateId);
    localStorage.setItem(getLocalStorageKey(athleteId), JSON.stringify(filtered));
    return true;
  } catch (err) {
    console.warn('[AthleteTemplates] Error al eliminar plantilla:', err);
    return false;
  }
}
