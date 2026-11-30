import type { GlobalVariable } from '../types/database.types';

export const PLAN_VARIABLE_DEFINITIONS: Readonly<Record<string, string>> = {
  "series de aproximacion": "Son series previas con poco peso para calentar los músculos y preparar las articulaciones sin cansarte. Ejemplo: Si vas a levantar 50kg, haces una serie previa con solo la barra o con 20kg.",
  "series de trabajo": "Son las series reales del plan donde el esfuerzo es alto y cuentan para el progreso. Ejemplo: Hacer 3 series de 10 repeticiones con el peso máximo que dominas.",
  "repeticiones": "Es el número de veces que realizas el movimiento completo del ejercicio dentro de una serie. Ejemplo: hacer 12 sentadillas seguidas sin parar.",
  "tempo": "Es la velocidad a la que realizas cada fase del movimiento (bajada, pausa y subida). Ejemplo: En sentadilla, bajar en 3 segundos, hacer 1 segundo de pausa abajo y subir rápido en 1 segundo.",
  "rir": "Indica cuántas repeticiones sientes que podrías haber hecho antes de llegar al fallo total. Ejemplo: Si haces 10 repeticiones con un RIR 2, significa que terminaste sintiendo que podrías haber hecho 2 más.",
  "descanso": "El tiempo que esperas entre una serie y otra para recuperar energía. Ejemplo: Cronometrar 2 minutos sentado antes de empezar la siguiente serie.",
  "peso": "Representa la resistencia externa que se opone a la contracción muscular para generar estímulo de adaptación en el organismo."
};

const DEFAULT_VARIABLES: readonly GlobalVariable[] = [
  { id: "series de aproximacion", label: "SERIES DE APROXIMACION", type: "number", defaultValue: "2" },
  { id: "series de trabajo", label: "SERIES DE TRABAJO", type: "text", defaultValue: "3" },
  { id: "repeticiones", label: "REPETICIONES", type: "text", defaultValue: "10-12" },
  { id: "tempo", label: "TEMPO", type: "text", defaultValue: "2:1:1" },
  { id: "rir", label: "RIR", type: "number", defaultValue: "2" },
  { id: "descanso", label: "DESCANSO(MIN)", type: "number", defaultValue: "120" },
  { id: "peso", label: "PESO(KG)", type: "text", defaultValue: "10" }
];

export function createPlanVariables(editor: 'coach' | 'athlete'): GlobalVariable[] {
  return DEFAULT_VARIABLES.map(variable => ({
    ...variable,
    // Existing plans persist different default rest values in each editor.
    defaultValue: editor === 'athlete' && variable.id === 'descanso' ? '2' : variable.defaultValue,
  }));
}

const VARIABLE_ALIASES: Record<string, string> = {
  gv_series: 'series de trabajo', gv_reps: 'repeticiones', gv_rir: 'rir',
  gv_descanso: 'descanso', gv_peso: 'peso', gv_tempo: 'tempo', gv_aproximacion: 'series de aproximacion',
  'peso(kg)': 'peso', 'descanso(min)': 'descanso',
};

export function canonicalPlanVariableKey(key: string): string {
  const normalized = key.toLowerCase().trim();
  return Object.prototype.hasOwnProperty.call(VARIABLE_ALIASES, normalized) ? VARIABLE_ALIASES[normalized] : normalized;
}

export function updatePlanDay<Day extends { id: string }>(
  days: Day[], dayId: string, update: (day: Day) => Day,
): Day[] {
  return days.map(day => day.id === dayId ? update(day) : day);
}

export function updatePlanExercise<Exercise extends { id: string }, Day extends { id: string; exercises: Exercise[] }>(
  days: Day[], dayId: string, exerciseId: string, update: (exercise: Day['exercises'][number]) => Day['exercises'][number],
): Day[] {
  return updatePlanDay(days, dayId, day => ({
    ...day,
    exercises: day.exercises.map(exercise => exercise.id === exerciseId ? update(exercise) : exercise),
  }));
}

export const normalizeMuscleGroup = (g: string | undefined | null): string => {
  if (!g) return '';
  const norm = g.toLowerCase().trim();
  if (norm.includes('pecho') || norm.includes('chest')) return 'Pecho';
  if (norm.includes('espalda') || norm.includes('back')) return 'Espalda';
  if (norm.includes('femoral') || norm.includes('isquio') || norm.includes('isquiotibiales') || norm.includes('isquiosurles') || norm.includes('isquiosurales')) return 'Isquiosurales';
  if (norm.includes('cuad') || norm.includes('cuádriceps') || norm.includes('cuadriceps')) return 'Cuádriceps';
  if (norm.includes('glute') || norm.includes('glúteo') || norm.includes('gluteo') || norm.includes('glúteos') || norm.includes('gluteos')) return 'Glúteos';
  if (norm.includes('hombro') || norm.includes('shoulder')) return 'Hombros';
  if (norm.includes('biceps') || norm.includes('bíceps')) return 'Bíceps';
  if (norm.includes('triceps') || norm.includes('tríceps')) return 'Tríceps';
  if (norm.includes('pantorrilla') || norm.includes('pantorrillas') || norm.includes('gemelo') || norm.includes('gemelos')) return 'Pantorrillas';
  if (norm.includes('core') || norm.includes('abdomen') || norm.includes('abs') || norm.includes('abdominales')) return 'Core';
  if (norm.includes('cardio') || norm.includes('aeróbico') || norm.includes('aerobico')) return 'Cardio';

  // Fallback: capitalizar primera letra
  return g.charAt(0).toUpperCase() + g.slice(1).toLowerCase();
};
