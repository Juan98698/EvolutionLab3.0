import type { LocalSesion, PlanData } from '../types/database.types';
import { autoRegulatePlanForNextWeek } from './periodizationEngine';
import { PERIODIZATION_SYNCED_EVENT, persistPlanSnapshot } from './planCache';
import { supabase } from './supabaseClient';
import { normalizePlan } from './normalizePlan';

export function periodizeRecordedSession(plan: PlanData, session: LocalSesion, guided: boolean) {
  if (!plan.periodizationConfig?.enabled || !session.ejercicios.length) return null;
  const next = autoRegulatePlanForNextWeek(plan, session.ejercicios.map(exercise => ({
    nombre: exercise.nombre,
    repsArray: exercise.repsArray,
    peso: exercise.peso,
    rir: exercise.rpe,
    fecha: exercise.fecha ?? session.fecha,
    descansoReal: exercise.descansoReal,
    feedback_estimulo: exercise.feedback_estimulo,
    feedback_recuperacion: exercise.feedback_recuperacion,
  })), { guided });
  if (next?.periodizationConfig) next.periodizationConfig.last_periodization_operation = session.operation_id;
  return next;
}

/** Replay against the active version, including any changes made by the trainer since the workout. */
export async function syncSessionPeriodization(ownerId: string, session: LocalSesion) {
  const planId = session.periodization?.planId;
  if (!planId || !session.operation_id) return;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const [{ data: row, error }, { data: athlete, error: profileError }] = await Promise.all([
      supabase.from('planes').select('datos_plan').eq('id', planId)
        .eq('cliente_id', ownerId).eq('activo', true).maybeSingle(),
      supabase.from('profiles').select('entrenador_id').eq('id', ownerId).single(),
    ]);
    if (error || profileError) throw error || profileError;
    if (!row?.datos_plan) return;
    const guided = Boolean(athlete?.entrenador_id);
    const next = periodizeRecordedSession(normalizePlan(row.datos_plan), session, guided);
    if (!next) return;
    const { data: result, error: writeError } = await supabase.rpc('save_session_periodization', {
      p_plan_id: planId,
      p_operation_id: session.operation_id,
      p_guided: guided,
      p_expected_plan: row.datos_plan,
      p_datos_plan: next,
    });
    if (writeError) throw writeError;
    if (result === 'stale') continue;
    if (result === 'saved') {
      try { persistPlanSnapshot(next, ownerId, planId); } catch { /* Server already committed. */ }
    }
    if (result === 'saved' || result === 'already_applied') {
      window.dispatchEvent(new CustomEvent(PERIODIZATION_SYNCED_EVENT, { detail: ownerId }));
    }
    if (result === 'saved' || result === 'already_applied' || result === 'inactive') return;
    throw new Error('El servidor no confirmó la periodización de la sesión.');
  }
  throw new Error('El plan cambió mientras se sincronizaba la sesión. Se volverá a intentar.');
}
