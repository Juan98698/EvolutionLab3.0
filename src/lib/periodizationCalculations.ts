/** 1RM, target loads and exercise matching used by the workout screens. */

const BRZYCKI_MAX_REPS = 36;

// ─── Despachador de motor de progresión (por ejercicio) ──────────────────────
// Cada ejercicio del plan elige, vía su campo `progression_type` (configurado
// hoy en SmartBlockBuilderModal), cuál de los dos motores lo gobierna:
//
// - undefined (default)                        → motor RIR/1RM de periodizationEngine.ts
//   (requiere periodizationConfig.enabled=true y ex.variables['rir'] en el
//   ejercicio — el comportamiento que ya existía antes de este despachador).
// - 'linear' | 'double' | 'undulating' | 'deload' → motor de reglas fijas
//   (ruleBasedProgression.ts — incrementos por %/kg basados en tendencias
//   de sesiones, sin necesitar que el atleta reporte RIR).
//
// Nunca corren los dos para el mismo ejercicio en el mismo ciclo — evita el
// problema de "dos motores escribiendo el mismo campo" que existía cuando
// overload.ts solo generaba notificaciones en paralelo sin saber del motor
// de periodización.
export type ProgressionEngineKind = 'rir_auto' | 'rules' | 'undulating' | 'deload_block';

const RULE_BASED_PROGRESSION_TYPES: ReadonlySet<string> = new Set(['linear', 'double']);
// 'undulating' y 'deload' se despachan a sus propios motores en
// templateBasedProgression.ts. A diferencia de 'linear'/'double', no
// son streaks de tendencia sino un valor determinístico según la semana del
// bloque, así que viven en un archivo y un tipo de motor separados.

export const resolveProgressionEngine = (ex: { progression_type?: string }): ProgressionEngineKind => {
  if (ex.progression_type === 'undulating') return 'undulating';
  if (ex.progression_type === 'deload') return 'deload_block';
  if (ex.progression_type && RULE_BASED_PROGRESSION_TYPES.has(ex.progression_type)) return 'rules';
  return 'rir_auto';
};

/** Available formulas for 1RM estimation and load prescription */
export type FormulaType = 'epley' | 'brzycki' | 'epley_brzycki_avg';

/** Detailed load prescription result with full reasoning metadata */
export interface LoadPrescription {
  weight: number;              // Final rounded weight (e.g., 87.5)
  exactWeight: number;         // Exact calculated weight before rounding (e.g., 88.95)
  pct1RM: number;              // Percentage of 1RM used (e.g., 0.75)
  oneRM: number;               // The 1RM value used (e.g., 118.6)
  reps: number;                // Target reps (e.g., 8)
  rir: number;                 // Target RIR (e.g., 2)
  effectiveReps: number;       // reps + rir (e.g., 10)
  roundingIncrement: number;   // The rounding increment used (e.g., 2.5)
  formula: FormulaType;        // Which formula was used
  formulaLabel: string;        // Human-readable formula name (e.g., "Epley (1985)")
  formulaExpression: string;   // The math expression (e.g., "30 / (30 + 8 + 2) = 75.0%")
  source: string;              // Scientific citation
}

// ─── 1. 1RM Estimation ──────────────────────────────────────────────────────

/**
 * Calculates estimated 1RM based on weight, reps achieved, and reps in reserve (RIR).
 * Uses an integrated Epley + Brzycki formula adjusted for RIR.
 *
 * BUG-07 fix: Brzycki denominator is now guarded with `<= BRZYCKI_MAX_REPS`
 * instead of `< 37`, preventing near-zero division with non-integer inputs.
 */
export const calculate1RM = (weight: number, reps: number, rir: number = 0): number => {
  if (weight <= 0 || reps <= 0) return 0;
  const effectiveReps = reps + rir;

  // Epley Formula
  const epley = weight * (1 + effectiveReps / 30);

  // Brzycki Formula — guarded to prevent near-zero or negative denominator
  const denominator = 1.0278 - 0.0278 * effectiveReps;
  const brzycki = (effectiveReps <= BRZYCKI_MAX_REPS && denominator > 0.01)
    ? weight / denominator
    : weight; // Fallback: raw weight when formula breaks down at high reps

  return Math.round(((epley + brzycki) / 2) * 10) / 10;
};

// ─── 2. Load Prescription ────────────────────────────────────────────────────

/**
 * Calculates the recommended training load (weight) for a given target rep count and RIR,
 * based on the athlete's estimated 1RM.
 */
export const getPrescribedLoad = (oneRM: number, reps: number, targetRIR: number): number => {
  if (oneRM <= 0 || reps <= 0) return 0;

  // Epley's inverse to find % of 1RM: %1RM = 30 / (30 + reps + RIR)
  const pct1RM = 30 / (30 + reps + targetRIR);

  // Suggested weight rounded to the nearest 2.5 kg (standard gym increments)
  const exactWeight = oneRM * pct1RM;
  return Math.round(exactWeight / 2.5) * 2.5;
};

/**
 * Detailed version of getPrescribedLoad that returns full reasoning metadata.
 * Supports formula selection: 'epley', 'brzycki', or 'epley_brzycki_avg'.
 * The rounding increment is configurable (default 2.5 kg).
 */
export const getPrescribedLoadDetailed = (
  oneRM: number,
  reps: number,
  targetRIR: number,
  formula: FormulaType = 'epley',
  roundingIncrement: number = 2.5
): LoadPrescription => {
  if (oneRM <= 0 || reps <= 0) {
    return {
      weight: 0, exactWeight: 0, pct1RM: 0, oneRM, reps, rir: targetRIR,
      effectiveReps: reps + targetRIR, roundingIncrement, formula,
      formulaLabel: getFormulaLabel(formula),
      formulaExpression: 'N/A (datos insuficientes)',
      source: getFormulaSource(formula),
    };
  }

  const effectiveReps = reps + targetRIR;
  let pct1RM: number;
  let formulaExpression: string;

  switch (formula) {
    case 'epley': {
      // Epley inverse: %1RM = 1 / (1 + effectiveReps / 30) = 30 / (30 + effectiveReps)
      pct1RM = 30 / (30 + effectiveReps);
      formulaExpression = `30 / (30 + ${reps} + ${targetRIR}) = ${(pct1RM * 100).toFixed(1)}%`;
      break;
    }
    case 'brzycki': {
      // Brzycki inverse: %1RM = (1.0278 - 0.0278 × effectiveReps)
      const rawPct = 1.0278 - 0.0278 * effectiveReps;
      pct1RM = Math.max(rawPct, 0.05); // Floor to prevent negative/zero
      formulaExpression = `1.0278 - 0.0278 × ${effectiveReps} = ${(pct1RM * 100).toFixed(1)}%`;
      break;
    }
    case 'epley_brzycki_avg':
    default: {
      const epleyPct = 30 / (30 + effectiveReps);
      const brzyckiPct = Math.max(1.0278 - 0.0278 * effectiveReps, 0.05);
      pct1RM = (epleyPct + brzyckiPct) / 2;
      formulaExpression = `Promedio(Epley: ${(epleyPct * 100).toFixed(1)}%, Brzycki: ${(brzyckiPct * 100).toFixed(1)}%) = ${(pct1RM * 100).toFixed(1)}%`;
      break;
    }
  }

  const exactWeight = oneRM * pct1RM;
  const weight = Math.round(exactWeight / roundingIncrement) * roundingIncrement;

  return {
    weight,
    exactWeight: Math.round(exactWeight * 100) / 100,
    pct1RM,
    oneRM,
    reps,
    rir: targetRIR,
    effectiveReps,
    roundingIncrement,
    formula,
    formulaLabel: getFormulaLabel(formula),
    formulaExpression,
    source: getFormulaSource(formula),
  };
};

/** Returns human-readable label for a formula type */
export const getFormulaLabel = (formula: FormulaType): string => {
  switch (formula) {
    case 'epley': return 'Epley (1985)';
    case 'brzycki': return 'Brzycki (1993)';
    case 'epley_brzycki_avg': return 'Promedio Epley-Brzycki';
    default: return 'Epley (1985)';
  }
};

/** Returns scientific citation for a formula type */
export const getFormulaSource = (formula: FormulaType): string => {
  switch (formula) {
    case 'epley': return 'Epley, B. (1985). Poundage Chart. Boyd Epley Workout. Lincoln, NE.';
    case 'brzycki': return 'Brzycki, M. (1993). Strength Testing. Journal of Physical Education, Recreation & Dance, 64(1), 88-90.';
    case 'epley_brzycki_avg': return 'Promedio de Epley (1985) y Brzycki (1993). LeSuer et al. (1997) validaron ambas fórmulas como igualmente precisas dentro de rangos de 1-10 RM.';
    default: return 'Epley, B. (1985).';
  }
};

/**
 * Parsea un string de rango de reps ("10-12", "10", "60s") y devuelve
 * { repsMin, repsMax }. Para strings sin rango, min === max.
 * Devuelve null si el string no contiene números (ej. "60s" sin número útil).
 */
export const parseRepsRange = (repsStr: string): { repsMin: number; repsMax: number } | null => {
  const nums = repsStr.match(/\d+/g);
  if (!nums || nums.length === 0) return null;
  const repsMin = parseInt(nums[0], 10);
  const repsMax = nums.length > 1 ? parseInt(nums[1], 10) : repsMin;
  return { repsMin, repsMax };
};

/**
 * Maps a normalized exercise name to one of the three tracked powerlifts.
 * Returns null for accessory/isolation exercises.
 */
export const mapExerciseToLiftKey = (normName: string): string | null => {
  // Only map primary compound variants — not accessories like "sentadilla búlgara"
  if (normName === 'sentadilla' || normName === 'sentadilla trasera' || normName === 'sentadilla con barra' || normName === 'back squat' || normName === 'sentadilla libre con barra') {
    return 'sentadilla';
  }
  if (normName === 'press de banca' || normName === 'press banca' || normName === 'bench press' || normName === 'press de banca plano' || normName === 'press banco plano con barra') {
    return 'press de banca';
  }
  if (normName === 'peso muerto' || normName === 'peso muerto convencional' || normName === 'deadlift' || normName === 'peso muerto sumo' || normName === 'peso muerto rumano con barra') {
    return 'peso muerto';
  }
  // Fallback: partial matching for flexibility, but only for clear compound names
  if (normName.includes('sentadilla') && !normName.includes('búlgar') && !normName.includes('bulgar')) {
    return 'sentadilla';
  }
  if ((normName.includes('press') && (normName.includes('banca') || normName.includes('banco'))) || normName.includes('bench')) {
    return 'press de banca';
  }
  if (normName.includes('peso muerto') || normName.includes('deadlift')) {
    return 'peso muerto';
  }
  return null;
};

export function getExerciseOneRepMax(name: string, marks: Record<string, number>): number {
  const normalized = (name || '').toLowerCase().trim();
  const alias = mapExerciseToLiftKey(normalized);
  const keys = [normalized, normalized.replace(/ /g, '_')];
  if (alias) {
    keys.push(alias, alias.replace(/ /g, '_'), alias.replace(/_/g, ' '));
    if (alias === 'press de banca') keys.push('press_banca');
  }
  for (const key of keys) {
    const value = Number(marks[key]);
    if (Number.isFinite(value) && value > 0) return value;
  }
  return 0;
}
