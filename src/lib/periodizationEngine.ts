/**
 * EvolutionLab Periodization & RIR Calculations Engine
 *
 * Implements scientific algorithms for:
 * 1. 1RM Estimation (Epley + Brzycki integrated with RIR)
 * 2. Load Prescription based on Reps + RIR
 * 3. Weekly Volume Auto-regulation (MEV / MAV / MRV)
 *    - Hipertrofia/mantenimiento → series/semana por grupo muscular (volumeThresholds.ts)
 *    - Fuerza general           → NL/semana por patrón de movimiento (strengthThresholds.ts)
 * 4. Biomechanical corrections for lift weak points
 * 5. Full-mesocycle auto-regulation with per-exercise deload
 */

import type { Exercise, PlanData, RecoveryFeedback, StimulusFeedback, TrainingDay, VolumeChange } from '../types/database.types';
import { queueVolumeProposal, volumeChange, workSets, WORK_SETS } from './volumeReview';
import { getThresholdsForMuscleGroup } from './volumeThresholds';
import {
  detectPatternFromExerciseName,
  evaluateStrengthVolume,
  getStrengthThreshold,
  MovementPattern,
} from './strengthThresholds';
import { isFunctionalExercise } from './exerciseUtils';
import { applyRuleBasedProgression } from './ruleBasedProgression';
import { applyUndulatingWeek, applyDeloadBlock } from './templateBasedProgression';
import {
  calculate1RM, getExerciseOneRepMax, getPrescribedLoadDetailed,
  mapExerciseToLiftKey, parseRepsRange, resolveProgressionEngine,
} from './periodizationCalculations';
import type { FormulaType } from './periodizationCalculations';

export {
  calculate1RM, getExerciseOneRepMax, getFormulaLabel, getFormulaSource,
  getPrescribedLoad, getPrescribedLoadDetailed, mapExerciseToLiftKey,
  parseRepsRange, resolveProgressionEngine,
} from './periodizationCalculations';
export type { FormulaType, LoadPrescription, ProgressionEngineKind } from './periodizationCalculations';

// ─── Strength NL weighting (Opción B) ────────────────────────────────────────
// Pondera NL por intensidad estimada desde RIR, igual que VolumeTracker.
// Mantiene coherencia entre lo que el tracker muestra y lo que el motor chequea.

const estimateIntensityPct = (reps: number, rir: number): number => {
  const totalReps = reps + rir;
  if (totalReps <= 0) return 80;
  return Math.round(100 / (1 + totalReps * 0.0333));
};

const getNLWeight = (intensityPct: number): number => {
  if (intensityPct >= 90) return 1.5;
  if (intensityPct >= 85) return 1.2;
  if (intensityPct >= 80) return 1.0;
  if (intensityPct >= 70) return 0.7;
  return 0.5;
};

const calcWeightedNL = (sets: number, reps: number, rir: number | null): number => {
  if (rir === null || reps === 0) return sets * reps;
  const intensity = estimateIntensityPct(reps, rir);
  const weight    = getNLWeight(intensity);
  return Math.round(sets * reps * weight * 10) / 10;
};
const MAX_SETS_PER_EXERCISE = 8;       // MRV ceiling per exercise
const MIN_SETS_DELOAD = 2;             // Minimum sets during a deload week
const EMA_DECAY_FACTOR = 0.85;         // Weight for old 1RM during downward EMA adjustment
const DELOAD_RIR = '4';                // Conservative RIR for active recovery weeks

// ─── Exported Interfaces ─────────────────────────────────────────────────────

export interface WeakPointCorrection {
  name: string;
  tempo: string;
  description: string;
}

export interface VolumeAdjustment {
  nextSets: number;
  triggerDeload: boolean;
  notes: string;
}

/** Shape of each exercise entry passed by AddSesion to the auto-regulation engine. */
export interface LoggedExerciseInput {
  nombre: string;
  repsArray: number[];
  peso: number | null;
  rir?: number | null;
  /** Fecha ISO (yyyy-mm-dd) de esta sesión. Usada por el motor de reglas fijas
   * para 'descanso_excesivo' (días desde la última sesión) y 'deload_sugerido'
   * (semanas consecutivas entrenando sin cortes largos). Si no se provee, esas
   * dos reglas simplemente no se evalúan — no rompen nada. */
  fecha?: string;
  /** Descanso REAL medido entre series de este ejercicio (segundos, promedio
   * de la sesión) — no el prescrito por el plan. Usado por 'autocarga_descanso_densidad'
   * en el motor de reglas fijas. Sin esto, esa regla no se evalúa. */
  descansoReal?: number;
  feedback_estimulo?: StimulusFeedback;
  feedback_recuperacion?: RecoveryFeedback;
}

const STIMULUS_TEXT: Record<StimulusFeedback, string> = {
  none: 'bajo o nulo', good: 'bueno', extreme: 'extremo',
};
const RECOVERY_TEXT: Record<RecoveryFeedback, string> = {
  recovered: 'completa', just_in_time: 'justo a tiempo', sore: 'insuficiente',
};

// ─── 2b. RIR Target por Semana ───────────────────────────────────────────────

/**
 * Calcula el RIR target para la semana actual del mesociclo.
 *
 * Principiante: baja cada 2 semanas (progresión 'lenta'), floor en 1.
 *   Nunca llega a RIR 0 — la técnica aún no está consolidada y el riesgo
 *   de lesión con fallo muscular supera el beneficio potencial.
 *
 * Intermedio:   baja cada semana (progresión 'normal'), floor en 0.
 *   Triple progresión: carga + reps + series. Llega a fallo en la última
 *   semana del bloque para maximizar el estímulo antes del deload.
 *
 * Avanzado:     igual que intermedio pero rir_inicial puede ser 4,
 *   permitiendo bloques de 5–6 semanas sin llegar a fallo prematuro.
 *
 * La fórmula de prescripción de carga usa el RIR resultante:
 *   peso = 1RM × [30 / (30 + reps + RIR_target)]
 * → RIR bajo = % 1RM alto = más peso automáticamente.
 * → Las dos palancas (RIR + 1RM actualizado) se potencian semana a semana.
 */
export const calcTargetRIRForWeek = (
  semanaActual: number,
  rirInicial: number,
  nivel: 'principiante' | 'intermedio' | 'avanzado',
  progresion: 'lenta' | 'normal' | 'agresiva' = 'normal'
): number => {
  // Principiantes no llegan a fallo (RIR mínimo 1)
  const floorRIR = nivel === 'principiante' ? 1 : 0;

  // 'lenta' baja cada 2 semanas; 'normal'/'agresiva' bajan cada semana
  const decrement = progresion === 'lenta'
    ? Math.floor((semanaActual - 1) / 2)
    : semanaActual - 1;

  return Math.max(floorRIR, rirInicial - decrement);
};

// ─── 2c. Progresión de Reps (Doble Progresión) ───────────────────────────────

/** Resultado del chequeo de progresión de reps */
export interface RepProgressionResult {
  newWeight: number;   // Nuevo peso prescripto (redondeado al incremento)
  newReps: number;     // Reps objetivo para la próxima sesión (repsMin del rango)
  note: string;        // Nota visible al atleta
}

/**
 * Detecta si el atleta completó el tope del rango de reps con RIR de sobra
 * y calcula el nuevo peso para la próxima sesión (doble progresión).
 *
 * La doble progresión funciona así:
 *   1. El atleta empieza en el MÍNIMO del rango (ej. 10 reps) con el peso dado.
 *   2. Cada sesión intenta llegar a más reps dentro del rango.
 *   3. Cuando llega al MÁXIMO (ej. 12) con RIR real > RIR_target + 1 (le sobra
 *      margen), el peso sube y vuelve al mínimo del rango.
 *
 * La condición "RIR real > RIR_target + 1" (margen de +1) evita subidas
 * prematuras: si el atleta hizo 12 reps con RIR 2 y el target era RIR 2,
 * no hay margen real — el peso no debería subir todavía.
 *
 * @param loggedMaxReps   Máximo de reps logrado en cualquier serie de la sesión
 * @param repsMax         Tope del rango del plan (ej. 12 de "10-12")
 * @param repsMin         Piso del rango del plan (ej. 10 de "10-12")
 * @param rirLogrado      RIR real reportado por el atleta
 * @param rirTarget       RIR objetivo de la semana actual (del plan)
 * @param oneRM           1RM actualizado del ejercicio
 * @param roundingIncrement  Incremento de redondeo en kg (default 2.5)
 * @returns RepProgressionResult si aplica la subida, null si no
 */
export const checkRepProgressionTrigger = (
  loggedMaxReps: number,
  repsMax: number,
  repsMin: number,
  rirLogrado: number | null | undefined,
  rirTarget: number,
  oneRM: number,
  roundingIncrement: number = 2.5
): RepProgressionResult | null => {
  if (rirLogrado == null) return null;
  // Condición: llegó al tope del rango Y le sobra al menos 1 RIR de margen
  if (loggedMaxReps < repsMax) return null;
  if (rirLogrado <= rirTarget + 1) return null;
  if (oneRM <= 0) return null;

  // Nuevo peso: prescripto para el MÍNIMO del rango con el RIR target actual
  // Volver al mínimo del rango con más peso = doble progresión clásica
  const pct1RM   = 30 / (30 + repsMin + rirTarget);
  const exact    = oneRM * pct1RM;
  const newWeight = Math.round(exact / roundingIncrement) * roundingIncrement;
  if (newWeight <= 0) return null;

  const margenExtra = rirLogrado - rirTarget;
  return {
    newWeight,
    newReps: repsMin,
    note: `🤖 Rango completado (${repsMax} reps con RIR ${rirLogrado}, objetivo RIR ${rirTarget} — ${margenExtra} de margen). Peso ajustado a ${newWeight} kg para retomar desde ${repsMin} reps.`,
  };
};

// ─── 3. Weak Point Corrections ───────────────────────────────────────────────

/**
 * Suggests mechanical corrections and accessory exercises based on lift weak points.
 */
export const getWeakPointCorrection = (
  lift: 'sentadilla' | 'banca' | 'peso_muerto',
  point: 'abajo' | 'mitad' | 'arriba' | 'pecho' | 'bloqueo' | 'despegue' | 'rodillas'
): WeakPointCorrection | null => {
  if (lift === 'sentadilla') {
    if (point === 'abajo') {
      return {
        name: 'Sentadilla con Pausa (Pause Squats)',
        tempo: '3-2-1-0',
        description: 'Baja en 3 segundos, sostén una pausa estricta de 2 segundos abajo en el punto más profundo para disipar la energía elástica, y sube de forma explosiva. Fortalece la salida concéntrica profunda.'
      };
    }
    if (point === 'mitad') {
      return {
        name: 'Pin Squats (Sentadilla desde Pines)',
        tempo: '2-1-1-0',
        description: 'Coloca los pines de seguridad en tu punto de estancamiento. Baja hasta apoyar la barra levemente, haz una pausa de 1 segundo sin perder tensión corporal y sube explosivamente.'
      };
    }
    if (point === 'arriba') {
      return {
        name: 'Sentadilla con Bandas / Cadenas',
        tempo: '2-0-1-0',
        description: 'Agrega resistencia acomodada (bandas elásticas o cadenas) para sobrecargar la porción superior del rango de movimiento y entrenar la fase de bloqueo final.'
      };
    }
  }

  if (lift === 'banca') {
    if (point === 'pecho') {
      return {
        name: 'Spoto Press',
        tempo: '3-1-1-0',
        description: 'Baja la barra de forma controlada y deténla exactamente a 2-3 cm del pecho. Sosténla inmóvil durante 1 segundo antes de presionar hacia arriba. Aumenta la estabilidad y fuerza en el arranque.'
      };
    }
    if (point === 'mitad') {
      return {
        name: 'Press de Banca con Tabla (Board Press)',
        tempo: '2-1-1-0',
        description: 'Coloca una tabla o taco de espuma sobre el pecho para recortar el rango de movimiento y sobrecargar el punto medio de empuje y la transición a los tríceps.'
      };
    }
    if (point === 'bloqueo') {
      return {
        name: 'Press de Banca con Agarre Estrecho (Close Grip)',
        tempo: '3-0-1-0',
        description: 'Cierra el agarre a la altura de los hombros para transferir el esfuerzo de empuje hacia los tríceps, fortaleciendo el bloqueo final del codo.'
      };
    }
  }

  if (lift === 'peso_muerto') {
    if (point === 'despegue') {
      return {
        name: 'Peso Muerto con Déficit',
        tempo: '2-1-1-0',
        description: 'Súbete a un disco de 20 kg o plataforma de 5-10 cm de altura. Esto aumenta el recorrido y te obliga a empujar con más fuerza con las piernas al iniciar el despegue.'
      };
    }
    if (point === 'rodillas') {
      return {
        name: 'Peso Muerto con Pausa bajo Rodillas',
        tempo: '2-2-1-0',
        description: 'Realiza el jalón desde el suelo, haz una pausa estricta de 2 segundos justo debajo de la rótula, y finaliza el movimiento bloqueando con fuerza. Mejora la tensión en la espalda.'
      };
    }
    if (point === 'bloqueo') {
      return {
        name: 'Rack Pulls (Peso Muerto parcial)',
        tempo: '1-0-1-0',
        description: 'Coloca la barra sobre pines a la altura de las rodillas. Realiza el tirón final sobrecargando los glúteos, el lumbar y el trapecio para afianzar el bloqueo terminal.'
      };
    }
  }

  return null;
};

// ─── 4. Microcycle Volume Auto-regulation ────────────────────────────────────

/**
 * Evaluates athlete feedback after a training session to auto-regulate sets for the next week.
 * Follows the MEV/MAV/MRV logic (RP Hypertrophy model).
 *
 * BUG-13 fix: `nivel` now gates volume progression strategy by athlete level.
 *
 * — PRINCIPIANTE: Volumen FIJO durante todo el mesociclo. Progresan exclusivamente
 *   via progresión lineal (más peso o más reps con el mismo peso). Aumentar series
 *   semana a semana genera daño muscular excesivo que su sistema no puede reparar,
 *   saboteando las ganancias. El MRV del principiante está pegado al MEV (4-10 series),
 *   por lo que no hay margen para acumulación dinámica.
 *
 * — INTERMEDIO: Progresión dinámica ondulante. Arrancan cerca del MEV y van sumando
 *   series de forma reactiva hasta alcanzar el MRV al final del bloque.
 *
 * — AVANZADO: Misma lógica dinámica que intermedio dentro de los grupos en foco.
 *   La especialización por grupos (MV para el resto) se maneja a nivel de plan
 *   config, no aquí.
 */
export const calculateNextMicrocycleVolume = (
  currentSets: number,
  stimulusFeedback: 'none' | 'good' | 'extreme',
  recoveryFeedback: 'recovered' | 'just_in_time' | 'sore',
  nivel: 'principiante' | 'intermedio' | 'avanzado' = 'intermedio'
): VolumeAdjustment => {
  if (currentSets <= 0) return { nextSets: 3, triggerDeload: false, notes: 'Volumen inicial por defecto.' };

  // ── PRINCIPIANTE: volumen fijo, solo puede bajar si hay mal recovery ────────
  // Su MEV y MRV están muy cerca, y su sensibilidad al estímulo es tan alta que
  // un volumen mínimo y constante ya produce adaptación máxima. La progresión
  // ocurre únicamente por carga y repeticiones (progresión lineal).
  if (nivel === 'principiante') {
    if (recoveryFeedback === 'sore') {
      const reducedSets = Math.max(1, currentSets - 1);
      return {
        nextSets: reducedSets,
        triggerDeload: currentSets >= 4,
        notes: 'Principiante con recuperación insuficiente. Se reduce 1 serie. Progresión por carga/reps, no por volumen.'
      };
    }
    // recovered o just_in_time → volumen intacto, progresión lineal en carga
    return {
      nextSets: currentSets,
      triggerDeload: false,
      notes: 'Principiante: volumen fijo. Progresa aumentando peso o repeticiones en la próxima sesión.'
    };
  }

  // ── INTERMEDIO / AVANZADO: progresión dinámica reactiva ────────────────────

  // Under-recovered: Athlete is sore or performance fell
  if (recoveryFeedback === 'sore') {
    const reducedSets = Math.max(1, currentSets - 1);
    return {
      nextSets: reducedSets,
      triggerDeload: currentSets >= 6, // Trigger automatic deload if under-recovering at high volumes
      notes: 'Bajo nivel de recuperación. Se reduce el volumen de series para favorecer la recuperación.'
    };
  }

  // Just in time: Muscle recovered exactly on training day
  if (recoveryFeedback === 'just_in_time') {
    return {
      nextSets: currentSets,
      triggerDeload: false,
      notes: 'Recuperación óptima. Se mantiene el volumen actual de series para consolidar adaptaciones.'
    };
  }

  // Recovered and ready for more:
  if (recoveryFeedback === 'recovered') {
    // Low or normal stimulus: increase volume to progress towards MAV
    if (stimulusFeedback === 'none' || stimulusFeedback === 'good') {
      const nextSets = Math.min(MAX_SETS_PER_EXERCISE, currentSets + 1);
      return {
        nextSets,
        triggerDeload: false,
        notes: 'Buena recuperación y estímulo moderado. Se incrementa +1 serie para avanzar hacia el MAV.'
      };
    }
    
    // Extreme stimulus: already at maximum benefit, don't increase sets further
    if (stimulusFeedback === 'extreme') {
      return {
        nextSets: currentSets,
        triggerDeload: false,
        notes: 'Estímulo extremo. Se mantiene el volumen para evitar sobrepasar el MRV prematuramente.'
      };
    }
  }

  return { nextSets: currentSets, triggerDeload: false, notes: 'Mantener volumen.' };
};

// ─── 5. Full Mesocycle Auto-regulation ───────────────────────────────────────

/**
 * Updates the athlete's functional 1RM mark for a lift using Exponential Moving Average.
 * - New PR detected → take the new value immediately.
 * - Lower estimate (detraining/fatigue) → gradual decay via EMA.
 * 
 * BUG-05 fix: Previously 1RM could only go up, trapping inflated marks after injury.
 */
const updateMarca1RM = (
  marcas: Record<string, number>,
  liftKey: string,
  newEstimate: number
): void => {
  const previousMark = marcas[liftKey] || 0;

  if (previousMark === 0 || newEstimate >= previousMark) {
    // First entry or new PR — accept immediately
    marcas[liftKey] = newEstimate;
  } else {
    // Performance regression — decay gradually via EMA to avoid drastic prescription drops
    marcas[liftKey] = Math.round(
      (EMA_DECAY_FACTOR * previousMark + (1 - EMA_DECAY_FACTOR) * newEstimate) * 10
    ) / 10;
  }
};

/**
 * Automatically calculates sets, updates functional 1RMs, and manages weeks / deloads
 * for the next microcycle based on the logged workout feedback (RP + MacroFactor hybrid).
 *
 * BUG-02 fix: Deload is now per-exercise (handled by calculateNextMicrocycleVolume).
 *             Global deload only triggers at end-of-block (currentWeek >= totalWeeks).
 * BUG-04 fix: When in deload week, per-exercise volume adjustments are SKIPPED to
 *             prevent double-reduction (feedback reduce + deload halving).
 * BUG-12 fix: Uses PlanData type instead of `any`.
 * BUG-13 fix: Passes `nivel` to calculateNextMicrocycleVolume — principiantes no suben series.
 * BUG-14 fix: Volume adjustment timing — el ajuste de volumen se aplica SOLO al cerrar el
 *             microciclo (última sesión de la semana). Las sesiones intermedias acumulan
 *             feedback en `config.weekly_session_feedback` sin tocar las series del plan.
 *             El 1RM se sigue actualizando en cada sesión (no tiene el mismo problema).
 *
 *             Lógica de cierre de microciclo:
 *             1. Cada sesión incrementa `sessions_completed_this_week`.
 *             2. Cuando `sessions_completed_this_week >= sessions_per_week`, se procesa
 *                el feedback acumulado y se avanza la semana.
 *             3. El feedback se consolida por ejercicio: si un músculo reportó
 *                recuperación mixta (sore en sesión A, recovered en sesión B),
 *                se toma el peor caso (sore gana). Para el estímulo, se promedia.
 */
export const autoRegulatePlanForNextWeek = (
  plan: PlanData,
  loggedExercises: LoggedExerciseInput[],
  { guided = false }: { guided?: boolean } = {},
): PlanData | null => {
  if (!plan) return null;

  // Deep clone to avoid mutations on the original plan object
  const updatedPlan: PlanData = JSON.parse(JSON.stringify(plan));

  if (!updatedPlan.periodizationConfig || !updatedPlan.periodizationConfig.enabled) {
    return updatedPlan;
  }

  const config = updatedPlan.periodizationConfig;
  const marcas = config.marcas_1rm || {};
  const currentWeek = config.semana_actual || 1;
  const totalWeeks = config.total_semanas || 4;
  const nivel = config.nivel_atleta as 'principiante' | 'intermedio' | 'avanzado';
  const isStrengthBlock = config.objetivo === 'fuerza';
  const finishedDeloads = new Set<Exercise>();
  const usesWeeklyRir = (exercise: Exercise) => (
    !finishedDeloads.has(exercise) && resolveProgressionEngine(exercise) === 'rir_auto'
  );
  const applyExerciseChange = (
    day: TrainingDay, exercise: Exercise, dayIndex: number, exerciseIndex: number,
    variables: Record<string, string>, reason: string, deload = false,
  ) => {
    if (guided && (deload || (variables[WORK_SETS] !== undefined && variables[WORK_SETS] !== workSets(exercise)))) {
      queueVolumeProposal(config, deload ? 'deload' : 'volume', reason, [
        volumeChange(day, exercise, dayIndex, exerciseIndex, variables),
      ]);
      return;
    }
    const previousSets = workSets(exercise);
    exercise.variables = { ...exercise.variables, ...variables };
    const nextSets = workSets(exercise);
    const sets = previousSets === nextSets ? '' : `Series de trabajo de ${previousSets} a ${nextSets}. `;
    const note = sets + reason;
    const currentNotes = variables.peso ? [] : exercise.progression_notes?.split(' | ')
      .filter(part => part && part !== exercise.volume_adjustment_note) ?? [];
    exercise.progression_notes = [...currentNotes, note].join(' | ');
    exercise.volume_adjustment_note = note;
  };

  // ── BUG-14: Inicializar contadores si son la primera sesión del bloque ─────
  if (config.sessions_per_week === undefined || config.sessions_per_week === 0) {
    config.sessions_per_week = updatedPlan.trainingDays?.length || 3;
  }
  if (config.sessions_completed_this_week === undefined) {
    config.sessions_completed_this_week = 0;
  }
  if (!config.weekly_session_feedback) {
    config.weekly_session_feedback = [];
  }

  // ── PASO 1: 1RM tracking — siempre se ejecuta en cada sesión ──────────────
  // El 1RM mejora con cada dato disponible. No hay riesgo de timing porque
  // no modifica series — solo actualiza el estimado funcional del atleta.
  loggedExercises.forEach(logged => {
    const normName = logged.nombre.toLowerCase().trim();
    const actualRIR = logged.rir;
    const repsArr = logged.repsArray || [];
    const lastSetReps = repsArr.length > 0 ? repsArr[repsArr.length - 1] : 0;

    if (lastSetReps > 0 && logged.peso != null && logged.peso > 0 && !isFunctionalExercise(logged)) {
      const currentEstimated1RM = calculate1RM(logged.peso, lastSetReps, actualRIR ?? undefined);
      if (currentEstimated1RM > 0) {
        updateMarca1RM(marcas, normName, currentEstimated1RM);
        const aliasKey = mapExerciseToLiftKey(normName);
        if (aliasKey && aliasKey !== normName) {
          updateMarca1RM(marcas, aliasKey, currentEstimated1RM);
        }
      }
    }

    // Acumular feedback semanal para aplicar al cerrar el microciclo.
    // Se guarda también grupo_muscular para consolidar por región corporal
    // además de por nombre — resuelve sesiones con varios grupos musculares
    // donde antes el feedback de pecho y espalda se mezclaba sin distinción.
    const estimulo = logged.feedback_estimulo ?? 'unreported';
    const recuperacion = logged.feedback_recuperacion ?? 'unreported';

    // Buscar grupo_muscular del ejercicio en el plan (el logged no lo trae)
    let grupoMuscularLogged: string | undefined;
    for (const day of updatedPlan.trainingDays || []) {
      const planEx = day.exercises?.find(
        e => e.nombre?.toLowerCase().trim() === normName
      ) as any;
      if (planEx?.grupo_muscular) {
        grupoMuscularLogged = planEx.grupo_muscular;
        break;
      }
    }

    config.weekly_session_feedback!.push({
      ejercicio:      logged.nombre,
      explicit:       true,
      estimulo,
      recuperacion,
      fecha:          new Date().toISOString().slice(0, 10),
      grupo_muscular: grupoMuscularLogged,
    });
  });

  config.marcas_1rm = marcas;

  // ── Recalcular pesos con el 1RM actualizado (siempre, cada sesión) ─────────
  // La prescripción de peso mejora con cada sesión aunque las series no cambien.
  // Si además el atleta completó el tope del rango con RIR de sobra, aplica
  // doble progresión: sube el peso y resetea a repsMin del rango.
  //
  // FIX: Se construye un Map de loggedExercises por nombre normalizado ANTES
  // del forEach de ejercicios del plan. Esto evita el bug donde el mismo
  // ejercicio presente en dos días distintos (ej. "Sentadilla" en Día A y Día C)
  // recibía la doble progresión dos veces: una por cada aparición en el plan,
  // ambas usando los datos del único loggedEntry encontrado por nombre.
  // Con el Map + Set de nombres ya procesados, la doble progresión se aplica
  // como máximo UNA vez por nombre de ejercicio por sesión.
  const loggedMap = new Map<string, typeof loggedExercises[0]>();
  for (const l of loggedExercises) {
    loggedMap.set(l.nombre.toLowerCase().trim(), l);
  }
  // Rastrear qué ejercicios ya tuvieron doble progresión aplicada en esta sesión
  const doubleProgressionApplied = new Set<string>();

  updatedPlan.trainingDays?.forEach((day, dayIndex) => {
    day.exercises?.forEach((ex, exerciseIndex) => {
      if (!ex.nombre || isFunctionalExercise(ex)) return;
      const normName = ex.nombre.toLowerCase().trim();

      // ── Despachador: reglas fijas en vez de RIR/1RM para este ejercicio ────
      if (resolveProgressionEngine(ex) === 'rules') {
        const loggedEntry = loggedMap.get(normName);
        if (!loggedEntry || !loggedEntry.repsArray?.length || loggedEntry.peso == null) return;

        if (!config.ruleProgressionState) config.ruleProgressionState = {};
        const prevState = config.ruleProgressionState[normName] || {};

        // Objetivo de reps explícito del entrenador, si lo configuró — mismo
        // criterio que usaba overload.ts, para que 'subir_peso_reps_objetivo'
        // compare contra una meta real y no contra el propio valor de la
        // sesión (lo cual la volvería trivial y le robaría el turno a
        // 'subir_reps_antes_peso', que debe evaluarse con una meta genuina).
        let repsObjetivo: number | undefined;
        const params = (ex as any).progression_params;
        if (ex.progression_type === 'double' && params?.repsMaximas) {
          repsObjetivo = parseInt(params.repsMaximas, 10) || undefined;
        } else if (ex.progression_type === 'linear' && params?.repeticiones) {
          const repsStr = String(params.repeticiones);
          repsObjetivo = repsStr.includes('-')
            ? (parseInt(repsStr.split('-')[1], 10) || undefined)
            : (parseInt(repsStr, 10) || undefined);
        }

        const result = applyRuleBasedProgression({
          peso: loggedEntry.peso,
          repsArray: loggedEntry.repsArray,
          rirLogrado: loggedEntry.rir ?? null,
          fecha: loggedEntry.fecha,
          descansoReal: loggedEntry.descansoReal,
          repsObjetivo,
          state: prevState,
        });

        config.ruleProgressionState[normName] = result.newState;

        if (result.newWeight != null || result.newRepsObjetivo != null || result.newSeries != null || result.newDescanso != null) {
          const variables: Record<string, string> = {};
          if (result.newWeight != null) variables.peso = `🤖 ${result.newWeight} kg`;
          if (result.newRepsObjetivo != null) variables.reps_objetivo = `🤖 ${result.newRepsObjetivo}`;
          if (result.newSeries != null) variables[WORK_SETS] = String(result.newSeries);
          if (result.newDescanso != null) variables.descanso = `🤖 ${result.newDescanso}`;
          if (result.newSeries != null) {
            applyExerciseChange(day, ex, dayIndex, exerciseIndex, variables, result.note ?? 'Descarga sugerida por la regla de semanas consecutivas.', true);
          } else {
            ex.variables = { ...ex.variables, ...variables };
            if (result.note) ex.progression_notes = result.note;
          }
        }
        return; // este ejercicio no pasa por el motor de RIR/1RM de abajo
      }

      if (resolveProgressionEngine(ex) === 'undulating') {
        const loggedEntry = loggedMap.get(normName);
        if (!loggedEntry) return;

        const params = (ex as any).progression_params || {};
        // El bloque ondulante no tiene "semana de inicio" propia — simplemente
        // sigue la semana global del plan (currentWeek), alternando fuerza en
        // impares e hipertrofia en pares. Es una progresión continua, igual
        // que 'linear'/'double' — no expira sola.
        const result = applyUndulatingWeek(currentWeek, params);

        applyExerciseChange(day, ex, dayIndex, exerciseIndex, {
          [WORK_SETS]: result.series, repeticiones: result.repeticiones, rir: result.rir,
        }, result.note);
        return;
      }

      if (resolveProgressionEngine(ex) === 'deload_block') {
        const loggedEntry = loggedMap.get(normName);
        if (!loggedEntry) return;

        const block = config.deloadBlockState?.[normName];
        const semanaInicio = block?.semanaInicio ?? currentWeek;
        const semanasTranscurridas = Math.max(0, currentWeek - semanaInicio);

        const params = (ex as any).progression_params || {};
        const result = applyDeloadBlock(semanasTranscurridas, params);

        const variables = { [WORK_SETS]: result.series, rir: result.rir };
        if (guided) {
          if (!block || !result.vigente) {
            queueVolumeProposal(config, 'deload', result.note, [{
              ...volumeChange(day, ex, dayIndex, exerciseIndex, variables),
              deloadBlockTransition: result.vigente ? 'start' : 'finish',
            }]);
          }
          return;
        }
        config.deloadBlockState ??= {};
        config.deloadBlockState[normName] ??= { semanaInicio };
        applyExerciseChange(day, ex, dayIndex, exerciseIndex, variables, result.note, true);

        if (!result.vigente) {
          // El bloque terminó: se revierte solo — el ejercicio vuelve al
          // motor de RIR/1RM la próxima vez que se evalúe, sin que el
          // entrenador tenga que acordarse de cambiarlo a mano.
          ex.progression_type = undefined;
          ex.progression_params = undefined;
          delete config.deloadBlockState[normName];
          finishedDeloads.add(ex);
        }
        return;
      }

      let oneRM = marcas[normName];
      if (!oneRM) {
        const alias = mapExerciseToLiftKey(normName);
        if (alias) oneRM = marcas[alias];
      }
      if (oneRM && oneRM > 0) {
        const repsStr      = ex.variables?.['repeticiones'] || '';
        const rirStr       = ex.variables?.['rir'] || '0';
        const rirMatch     = rirStr.match(/\d+/);
        const targetRIR    = rirMatch ? parseFloat(rirMatch[0]) : 0;
        const roundingIncrement = config.redondeo_peso ?? 2.5;
        const parsedRange  = parseRepsRange(repsStr);

        if (!parsedRange) return;
        const { repsMin, repsMax } = parsedRange;

        // Buscar el ejercicio en la sesión loggeada usando el Map O(1)
        const loggedEntry = loggedMap.get(normName);

        let appliedProgression = false;

        // Doble progresión: solo si fue loggeado en esta sesión Y no se aplicó
        // ya en otro día del mismo plan (ejercicio repetido en múltiples días)
        if (loggedEntry && loggedEntry.repsArray.length > 0 && !doubleProgressionApplied.has(normName)) {
          const loggedLastSetReps = loggedEntry.repsArray[loggedEntry.repsArray.length - 1];
          const rirLogrado        = loggedEntry.rir;

          const progressionResult = checkRepProgressionTrigger(
            loggedLastSetReps,
            repsMax,
            repsMin,
            rirLogrado,
            targetRIR,
            oneRM,
            roundingIncrement
          );

          if (progressionResult) {
            if (!ex.variables) ex.variables = {};
            ex.variables['peso']          = `🤖 ${progressionResult.newWeight} kg`;
            // Coherencia peso↔reps: el nuevo peso fue calculado exactamente
            // para rendir `newReps` (= repsMin del rango) al RIR objetivo —
            // no es un descuento arbitrario, es el mismo cálculo de %1RM que
            // produjo el peso. Se guarda aparte de 'repeticiones' (que debe
            // seguir intacto como el rango "10-12" definido por el entrenador,
            // ya que checkRepProgressionTrigger de la próxima sesión necesita
            // ese rango completo, no un número fijo).
            ex.variables['reps_objetivo'] = `🤖 ${progressionResult.newReps}`;
            ex.progression_notes          = progressionResult.note;
            appliedProgression            = true;
            doubleProgressionApplied.add(normName);
          }
        }

        // Si no hubo doble progresión, prescripción estándar desde 1RM.
        // applyPrescribedWeightToExercise calcula el peso para repsMin al RIR
        // objetivo y guarda peso + reps_objetivo juntos de forma coherente.
        if (!appliedProgression) {
          const rounding = config.redondeo_peso ?? 2.5;
          const formula = config.formula_preferida || 'epley';
          const prevWeight = ex.variables?.['peso'];
          const updatedEx = applyPrescribedWeightToExercise(ex, oneRM, formula, rounding);
          ex.variables = updatedEx.variables;
          if (prevWeight && ex.variables?.['peso'] && prevWeight !== ex.variables['peso']) {
            const cleanNewWeight = String(ex.variables['peso']).replace(/^🤖\s*/, '');
            const rounded1RM = Math.round(oneRM * 10) / 10;
            ex.progression_notes = `🤖 Peso ajustado a ${cleanNewWeight} según tu 1RM actualizado (${rounded1RM} kg).`;
          }
        }
      }
    });
  });

  // ── PASO 2: Incrementar contador de sesiones completadas ──────────────────
  config.sessions_completed_this_week += 1;
  const isLastSessionOfWeek =
    config.sessions_completed_this_week >= (config.sessions_per_week || 3);
  const isEndOfBlock = currentWeek >= totalWeeks;

  // ── PASO 3: Si NO es la última sesión, guardar y salir ─────────────────────
  // El plan se guarda con el 1RM y el peso actualizado, pero las series
  // no cambian hasta que se complete la semana entera.
  if (!isLastSessionOfWeek) {
    config.has_new_updates = true;
    return updatedPlan;
  }

  // ── PASO 4: Es la última sesión — procesar feedback acumulado ──────────────
  // Consolidar el feedback de toda la semana por ejercicio.
  // Regla de consolidación:
  //   Recuperación: worst-case (sore > just_in_time > recovered)
  //   Estímulo:     worst-case hacia extremo (extreme > good > none)
  const RECOVERY_RANK: Record<string, number> = {
    sore: 2, just_in_time: 1, recovered: 0,
  };
  const STIMULUS_RANK: Record<string, number> = {
    extreme: 2, good: 1, none: 0,
  };

  // Feedback consolidado por nombre de ejercicio (resolución fina)
  const consolidatedFeedback: Record<string, {
    estimulo: 'none' | 'good' | 'extreme';
    recuperacion: 'recovered' | 'just_in_time' | 'sore';
  }> = {};

  // Feedback consolidado por grupo muscular (visión sistémica de fatiga regional).
  // Permite distinguir: "pecho fatigado pero espalda bien" dentro de la misma sesión.
  // Si un ejercicio no tiene grupo_muscular registrado, se omite en esta vista.
  const consolidatedFeedbackByGroup: Record<string, {
    estimulo: 'none' | 'good' | 'extreme';
    recuperacion: 'recovered' | 'just_in_time' | 'sore';
    count: number;  // cuántos ejercicios aportaron feedback a este grupo
  }> = {};

  const incompleteFeedback = new Set<string>();
  (config.weekly_session_feedback || []).forEach(fb => {
    // Consolidar por nombre de ejercicio (peor caso de la semana)
    const key = fb.ejercicio.toLowerCase().trim();
    if (!fb.explicit || fb.estimulo === 'unreported' || fb.recuperacion === 'unreported') {
      incompleteFeedback.add(key);
      return;
    }
    if (!consolidatedFeedback[key]) {
      consolidatedFeedback[key] = { estimulo: fb.estimulo, recuperacion: fb.recuperacion };
    } else {
      if (RECOVERY_RANK[fb.recuperacion] > RECOVERY_RANK[consolidatedFeedback[key].recuperacion]) {
        consolidatedFeedback[key].recuperacion = fb.recuperacion;
      }
      if (STIMULUS_RANK[fb.estimulo] > STIMULUS_RANK[consolidatedFeedback[key].estimulo]) {
        consolidatedFeedback[key].estimulo = fb.estimulo;
      }
    }

    // Consolidar por grupo muscular (peor caso entre todos los ejercicios del grupo)
    if (fb.grupo_muscular) {
      const gKey = fb.grupo_muscular.toLowerCase().trim();
      if (!consolidatedFeedbackByGroup[gKey]) {
        consolidatedFeedbackByGroup[gKey] = {
          estimulo:    fb.estimulo,
          recuperacion: fb.recuperacion,
          count:        1,
        };
      } else {
        consolidatedFeedbackByGroup[gKey].count += 1;
        if (RECOVERY_RANK[fb.recuperacion] > RECOVERY_RANK[consolidatedFeedbackByGroup[gKey].recuperacion]) {
          consolidatedFeedbackByGroup[gKey].recuperacion = fb.recuperacion;
        }
        if (STIMULUS_RANK[fb.estimulo] > STIMULUS_RANK[consolidatedFeedbackByGroup[gKey].estimulo]) {
          consolidatedFeedbackByGroup[gKey].estimulo = fb.estimulo;
        }
      }
    }
  });

  // ── PASO 5: Aplicar ajuste de volumen con el feedback consolidado ──────────
  // BUG-02 + BUG-04: Deload global SOLO al final del bloque o por fatiga sistémica.
  // BUG-13: nivel gatilla la lógica correcta en calculateNextMicrocycleVolume.
  // FIX triggerDeload: los votos de deload de ejercicios individuales se acumulan
  // aquí. Si más de la mitad de los ejercicios con feedback votan deload, se
  // trata como cierre anticipado de bloque (fatiga sistémica mid-block).
  const weeklyVolumeMap: Record<string, number> = {};
  const weeklyNLMap: Record<string, number>     = {};
  const deloadSignals = new Set<string>();
  const eligibleExercises = new Set<string>();
  const weeklyAdjustments: Array<() => void> = [];

  if (!isEndOfBlock) {
    // Precalcular volumen semanal actual para chequeo de MRV
    updatedPlan.trainingDays?.forEach(day => {
      day.exercises?.forEach(ex => {
        const setsStr   = ex.variables?.['series de trabajo'] || ex.variables?.['series'] || '3';
        const sets      = parseInt(setsStr, 10) || 3;
        const repsStr   = ex.variables?.['repeticiones'] || '5';
        const repsMatch = repsStr.match(/\d+/);
        const reps      = repsMatch ? parseInt(repsMatch[0], 10) : 5;

        if (isStrengthBlock) {
          const pattern = (ex as any).movement_pattern || detectPatternFromExerciseName((ex as any).nombre || '');
          if (pattern) {
            const rirRaw = ex.variables?.['rir'];
            const rirVal = (rirRaw === undefined || rirRaw === '')
              ? null
              : parseInt(rirRaw.match(/\d+/)?.[0] || '2', 10);
            weeklyNLMap[pattern] = Math.round(
              ((weeklyNLMap[pattern] || 0) + calcWeightedNL(sets, reps, rirVal)) * 10
            ) / 10;
          }
        } else {
          const gm = getThresholdsForMuscleGroup(
            (ex as any).grupo_muscular || '', nivel, config.objetivo as any
          ).gm;
          weeklyVolumeMap[gm] = (weeklyVolumeMap[gm] || 0) + sets;
        }
      });
    });

    // Aplicar ajuste por ejercicio usando el feedback consolidado de la semana
    updatedPlan.trainingDays?.forEach((day, dayIndex) => {
      day.exercises?.forEach((foundEx, exerciseIndex) => {
        // Ejercicios gobernados por cualquier motor que no sea el RIR/1RM
        // default quedan fuera del ajuste semanal de series/RIR de la
        // periodización — la idea del despachador es que un motor u otro
        // gobierne el ejercicio por completo, no que varios lo toquen parcialmente.
        if (!usesWeeklyRir(foundEx)) return;

        const normName = (foundEx.nombre || '').toLowerCase().trim();
        if (!normName) return;
        eligibleExercises.add(normName);
        const feedback = consolidatedFeedback[normName];
        if (!feedback) {
          if (incompleteFeedback.has(normName)) {
            weeklyAdjustments.push(() => {
              foundEx.volume_adjustment_note = 'Feedback incompleto de estímulo y recuperación. Se mantienen las series vigentes.';
            });
          }
          return;
        }

        const currentSetsStr = foundEx.variables?.['series de trabajo'] || foundEx.variables?.['series'] || '3';
        const currentSets    = parseInt(currentSetsStr, 10) || 3;

        // muscle_groups_in_focus: si está definido y el grupo del ejercicio NO
        // está en foco, aplicar volumen de mantenimiento (MV ≈ MEV × 0.4).
        // El motor sigue usando el feedback del ejercicio individual para NO
        // perder sensibilidad, pero ignora la señal de subida de volumen.
        const focusGroups   = config.muscle_groups_in_focus;
        const exGrupo       = (foundEx.grupo_muscular || '').toLowerCase().trim();
        const isInFocus     = !focusGroups
          || focusGroups.length === 0
          || focusGroups.map((g: string) => g.toLowerCase().trim()).includes(exGrupo);

        // Para grupos fuera de foco: usar feedback del grupo muscular si existe
        // (más preciso que el del ejercicio individual), forzar mantenimiento.
        const feedbackForCalc = isInFocus
          ? feedback
          : (consolidatedFeedbackByGroup[exGrupo] || feedback);

        const { nextSets: rawNextSets, triggerDeload, notes: rawNotes } = calculateNextMicrocycleVolume(
          currentSets,
          feedbackForCalc.estimulo,
          feedbackForCalc.recuperacion,
          nivel
        );

        // Si el grupo no está en foco: bloquear subida de series (MV fijo).
        // Bajas por feedback (sore, triggerDeload) sí aplican — proteger recuperación.
        const nextSets = isInFocus && !incompleteFeedback.has(normName)
          ? rawNextSets
          : Math.min(rawNextSets, currentSets);   // nunca sube, puede bajar
        let notes = rawNotes;
        if (rawNextSets > currentSets && nextSets === currentSets) {
          notes = incompleteFeedback.has(normName)
            ? 'Feedback incompleto en parte de la semana. Se mantienen las series vigentes.'
            : `Grupo fuera de foco (${exGrupo || 'sin grupo'}). Se mantiene el volumen de mantenimiento (MV).`;
        }

        // Acumular votos de deload — cada ejercicio tiene voz
        if (triggerDeload && feedback.recuperacion === 'sore') deloadSignals.add(normName);

        let finalSets  = nextSets;
        let finalNotes = notes;

        if (nextSets > currentSets) {
          if (isStrengthBlock) {
            const pattern = (foundEx as Exercise & { movement_pattern?: MovementPattern }).movement_pattern
              || detectPatternFromExerciseName(foundEx.nombre || '');
            if (pattern) {
              const repsStr   = foundEx.variables?.['repeticiones'] || '5';
              const repsMatch = repsStr.match(/\d+/);
              const reps      = repsMatch ? parseInt(repsMatch[0], 10) : 5;
              const rirRaw    = foundEx.variables?.['rir'];
              const rirVal    = (rirRaw === undefined || rirRaw === '')
                ? null
                : parseInt(rirRaw.match(/\d+/)?.[0] || '2', 10);
              const currentNL = weeklyNLMap[pattern] || 0;
              const addedNL   = calcWeightedNL(nextSets - currentSets, reps, rirVal);
              const threshold = getStrengthThreshold(pattern, nivel);

              if (currentNL + addedNL > threshold.mrv) {
                finalSets  = currentSets;
                finalNotes = `MRV de fuerza alcanzado para ${threshold.label} (${nivel}): `
                  + `${currentNL} NL★ actuales ≥ ${threshold.mrv} NL★/semana. `
                  + `No se incrementan series. Señales a monitorear: ${threshold.mrvSignals[0]}.`;
              } else {
                weeklyNLMap[pattern] = Math.round((currentNL + addedNL) * 10) / 10;
              }
            }
          } else {
            const gm        = getThresholdsForMuscleGroup(foundEx.grupo_muscular || '', nivel, config.objetivo as any).gm;
            const threshold = getThresholdsForMuscleGroup(gm, nivel, config.objetivo as any);
            if (weeklyVolumeMap[gm] >= threshold.mrv) {
              finalSets  = currentSets;
              finalNotes = `Límite MRV (${threshold.mrv} series) alcanzado para ${gm}. `
                + `No se incrementan series para evitar sobreentrenamiento.`;
            } else {
              weeklyVolumeMap[gm] += (nextSets - currentSets);
            }
          }
        }

        weeklyAdjustments.push(() => {
          const evidence = `Feedback semanal ${feedbackForCalc === feedback ? 'del ejercicio' : 'del grupo muscular'} con estímulo ${STIMULUS_TEXT[feedbackForCalc.estimulo]} y recuperación ${RECOVERY_TEXT[feedbackForCalc.recuperacion]}.`;
          applyExerciseChange(day, foundEx, dayIndex, exerciseIndex, { [WORK_SETS]: String(finalSets) }, `${finalNotes} ${evidence}`);
        });
      });
    });
  }

  // ── Deload mid-block por fatiga sistémica ─────────────────────────────────
  // Exigir señales de la mayoría de los ejercicios elegibles del plan evita
  // que una respuesta aislada dispare la descarga cuando falta feedback.
  // Distinción importante vs isEndOfBlock:
  //   - isEndOfBlock: deload planificado → semana_actual se resetea a 1
  //   - isMidBlockDeload: deload de emergencia → semana_actual se mantiene
  //     para que el bloque continúe desde donde estaba al recuperarse.
  const isMidBlockDeload = !isEndOfBlock
    && deloadSignals.size > eligibleExercises.size / 2;

  // ── PASO 6: Avanzar semana / cerrar bloque ─────────────────────────────────
  const applyDeload = isEndOfBlock || isMidBlockDeload;

  if (applyDeload) {
    const reason = isEndOfBlock
      ? `Descarga programada al cerrar la semana ${currentWeek} de ${totalWeeks} del bloque.`
      : `Descarga anticipada por fatiga. ${deloadSignals.size} de ${eligibleExercises.size} ejercicios del plan registraron recuperación insuficiente con volumen alto.`;
    const changes: VolumeChange[] = [];
    updatedPlan.trainingDays?.forEach((day, dayIndex) => {
      day.exercises?.forEach((ex, exerciseIndex) => {
        if (!ex.nombre?.trim() || !usesWeeklyRir(ex)) return;
        const originalSets = parseInt(workSets(ex), 10) || 3;
        const series = String(Math.min(originalSets, Math.max(MIN_SETS_DELOAD, Math.round(originalSets / 2))));
        if (series === workSets(ex) && ex.variables?.rir === DELOAD_RIR) return;
        const variables = { [WORK_SETS]: series, rir: DELOAD_RIR };
        if (guided) changes.push(volumeChange(day, ex, dayIndex, exerciseIndex, variables));
        else applyExerciseChange(day, ex, dayIndex, exerciseIndex, variables, reason, true);
      });
    });
    if (guided) queueVolumeProposal(config, 'deload', reason, changes, {
      wholeBlock: true, fatigueWeek: isMidBlockDeload ? currentWeek : undefined,
    });

    if (isEndOfBlock) {
      // Deload planificado → reiniciar bloque
      config.semana_actual        = 1;
      config.mrv_limite_alcanzado = false;
    } else {
      // Deload mid-block → conservar semana actual, marcar para que la UI
      // pueda mostrar un aviso al entrenador ("deload anticipado por fatiga")
      if (!guided) config.mrv_limite_alcanzado = true;
      // semana_actual NO cambia: el bloque reanuda desde aquí al recuperarse
    }
  } else {
    weeklyAdjustments.forEach(apply => apply());
    const newWeek = currentWeek + 1;
    config.semana_actual = newWeek;

    // ── Progresión RIR por nivel (Plan de Progresión Israetel) ─────────────
    // Calcula el RIR target para la semana entrante y lo inyecta en todos
    // los ejercicios. La fórmula de prescripción de carga lo toma en el
    // Paso 2 de la próxima sesión → peso sube automáticamente al bajar RIR.
    //
    // rir_override_manual: si el entrenador activó este flag, el motor NO
    // sobreescribe el RIR — respeta el valor que el entrenador fijó a mano.
    // Útil para semanas de transición, pruebas de fuerza, o protocolos
    // específicos que no siguen la progresión estándar del mesociclo.
    if (!config.rir_override_manual) {
      const rirInicial    = config.rir_inicial    ?? (nivel === 'avanzado' ? 4 : 3);
      const rirProgresion = config.rir_progresion ?? (nivel === 'principiante' ? 'lenta' : 'normal');
      const newTargetRIR  = calcTargetRIRForWeek(newWeek, rirInicial, nivel, rirProgresion);

      updatedPlan.trainingDays?.forEach(day => {
        day.exercises?.forEach(ex => {
          if (!usesWeeklyRir(ex)) return;
          if (!ex.variables) ex.variables = {};
          ex.variables['rir'] = String(newTargetRIR);
        });
      });
    }
    // Si rir_override_manual = true: el RIR de cada ejercicio queda intacto.
  }

  // ── PASO 7: Resetear contadores semanales ─────────────────────────────────
  config.sessions_completed_this_week = 0;
  config.weekly_session_feedback      = [];
  config.has_new_updates              = true;

  // ── PASO 8: Historial de microciclos ──────────────────────────────────────
  if (!updatedPlan.microcycles) updatedPlan.microcycles = [];

  const prevMicro = updatedPlan.microcycles.find(m => m.weekNumber === currentWeek);
  if (prevMicro) {
    prevMicro.isCompleted = true;
  }

  const newWeekNumber = updatedPlan.periodizationConfig.semana_actual || currentWeek;
  const existingNewMicro = updatedPlan.microcycles.find(m => m.weekNumber === newWeekNumber);
  if (existingNewMicro) {
    existingNewMicro.trainingDays = updatedPlan.trainingDays || [];
    existingNewMicro.isCompleted  = false;
  } else {
    updatedPlan.microcycles.push({
      weekNumber:   newWeekNumber,
      isCompleted:  false,
      trainingDays: updatedPlan.trainingDays || [],
    });
  }

  return updatedPlan;
};

// ─── 6. Strength Volume Diagnostics ──────────────────────────────────────────

/**
 * Evalúa el estado de volumen de fuerza de un plan completo.
 * Recorre todos los ejercicios, detecta su patrón de movimiento,
 * acumula NL semanales y devuelve el diagnóstico por patrón.
 *
 * Uso: llamar desde la UI para mostrar alertas en bloques de fuerza,
 * equivalente a evaluateVolumeStatus() en bloques de hipertrofia.
 */
export const evaluateStrengthPlanVolume = (
  plan: PlanData,
  nivel: 'principiante' | 'intermedio' | 'avanzado' = 'intermedio'
): Record<MovementPattern, ReturnType<typeof evaluateStrengthVolume>> => {
  const nlMap: Record<string, number> = {};

  plan.trainingDays?.forEach(day => {
    day.exercises?.forEach(ex => {
      const pattern = (ex as any).movement_pattern || detectPatternFromExerciseName((ex as any).nombre || '');
      if (!pattern) return;

      const setsStr  = ex.variables?.['series de trabajo'] || ex.variables?.['series'] || '3';
      const repsStr  = ex.variables?.['repeticiones'] || '5';
      const sets     = parseInt(setsStr, 10) || 3;
      const repsMatch = repsStr.match(/\d+/);
      const reps     = repsMatch ? parseInt(repsMatch[0], 10) : 5;

      nlMap[pattern] = (nlMap[pattern] || 0) + (sets * reps);
    });
  });

  const result = {} as Record<MovementPattern, ReturnType<typeof evaluateStrengthVolume>>;

  for (const [pattern, nl] of Object.entries(nlMap)) {
    result[pattern as MovementPattern] = evaluateStrengthVolume(
      pattern as MovementPattern,
      nl,
      nivel
    );
  }

  return result;
};


/**
 * Aplica de forma coherente el peso prescripto y el objetivo de reps (reps_objetivo)
 * a las variables de un ejercicio basándose en su 1RM, RIR target, fórmula y redondeo.
 *
 * Sincroniza 'peso' (ej. "🤖 87.5 kg") y 'reps_objetivo' (ej. "🤖 10") en un solo lugar,
 * garantizando que el modo inmersivo (ActiveSession) y el planificador (PlanPlanner)
 * compartan exactamente la misma meta de repeticiones sin divergencias ni sobrecargas.
 */
export const applyPrescribedWeightToExercise = (
  ex: any,
  oneRM: number,
  formula: FormulaType = 'epley',
  roundingIncrement: number = 2.5
): any => {
  if (!ex || !ex.nombre || isFunctionalExercise(ex)) return ex;

  const updatedVars = { ...(ex.variables || {}) };

  if (!oneRM || oneRM <= 0) {
    // Si no hay 1RM válido, limpiar variables autogeneradas por el motor (🤖)
    let changed = false;
    if (updatedVars['peso'] && String(updatedVars['peso']).startsWith('🤖')) {
      delete updatedVars['peso'];
      changed = true;
    }
    if (updatedVars['reps_objetivo'] && String(updatedVars['reps_objetivo']).startsWith('🤖')) {
      delete updatedVars['reps_objetivo'];
      changed = true;
    }
    return changed ? { ...ex, variables: updatedVars } : ex;
  }

  const repsStr = updatedVars['repeticiones'] || updatedVars['reps'] || '';
  const parsedRange = parseRepsRange(repsStr);
  const repsMin = parsedRange ? parsedRange.repsMin : 0;
  if (repsMin <= 0) return ex;

  const rirStr = updatedVars['rir'] || '2';
  const rirMatch = String(rirStr).match(/\d+/);
  const targetRIR = rirMatch ? parseFloat(rirMatch[0]) : 2;

  const prescribed = getPrescribedLoadDetailed(oneRM, repsMin, targetRIR, formula, roundingIncrement);
  if (prescribed.weight <= 0) return ex;

  updatedVars['peso'] = `🤖 ${prescribed.weight} kg`;
  updatedVars['reps_objetivo'] = `🤖 ${repsMin}`;

  return {
    ...ex,
    variables: updatedVars,
  };
};

/**
 * Recalcula los pesos sugeridos en kg y reps_objetivo para una lista de días de entrenamiento
 * basándose en las marcas de 1RM del atleta y las fórmulas científicas.
 */
export const recalculatePlanWeights = (
  days: any[],
  marcas: Record<string, number>,
  formulaOverride?: 'epley' | 'brzycki' | 'epley_brzycki_avg',
  roundingOverride?: number
): any[] => {
  const formula = formulaOverride || 'epley';
  const rounding = roundingOverride ?? 2.5;

  return (days || []).map((day: any) => ({
    ...day,
    exercises: (day.exercises || []).map((ex: any) => {
      if (!ex.nombre || isFunctionalExercise(ex)) return ex;
      return applyPrescribedWeightToExercise(ex, getExerciseOneRepMax(ex.nombre, marcas), formula, rounding);
    })
  }));
};
