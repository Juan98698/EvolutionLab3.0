import { describe, expect, it } from 'vitest';
import type { PlanData } from '../../types/database.types';
import { autoRegulatePlanForNextWeek, type LoggedExerciseInput } from '../periodizationEngine';
import { reviewVolumeProposal, WORK_SETS } from '../volumeReview';

const workout: LoggedExerciseInput = {
  nombre: 'Sentadilla', peso: 60, repsArray: [10, 10, 10], rir: 2, fecha: '2026-12-13',
};
const feedback: LoggedExerciseInput = { ...workout, feedback_estimulo: 'good', feedback_recuperacion: 'recovered' };

function makePlan(): PlanData {
  return {
    trainingDays: [{ id: 'day-1', name: 'Piernas', exercises: [{
      id: 'exercise-1', nombre: workout.nombre, grupo_muscular: 'Cuádriceps',
      variables: { [WORK_SETS]: '3', rir: '3', repeticiones: '10-12', peso: '60 kg' },
    }] }],
    periodizationConfig: { enabled: true, nivel_atleta: 'intermedio', semana_actual: 1, total_semanas: 4 },
  };
}

const exercise = (plan: PlanData) => plan.trainingDays![0].exercises[0];

describe('Señales de volumen y revisión del entrenador', () => {
  it('registra la ausencia, mantiene series con respuesta incompleta y permite recalibrar el 1RM', () => {
    const plan = makePlan();
    plan.periodizationConfig!.sessions_per_week = 2;
    const intermediate = autoRegulatePlanForNextWeek(plan, [workout])!;
    expect(intermediate.periodizationConfig!.weekly_session_feedback).toEqual([
      expect.objectContaining({ estimulo: 'unreported', recuperacion: 'unreported' }),
    ]);
    const result = autoRegulatePlanForNextWeek(intermediate, [{ ...workout, feedback_estimulo: 'good' }])!;
    expect(exercise(result).variables[WORK_SETS]).toBe('3');
    expect(exercise(result).volume_adjustment_note).toContain('Feedback incompleto');
    expect(result.periodizationConfig!.marcas_1rm?.sentadilla).toBeGreaterThan(60);
    expect(result.periodizationConfig!.semana_actual).toBe(2);
  });

  it('ignora feedback antiguo ambiguo y conserva el volumen si falta parte de la semana', () => {
    const plan = makePlan();
    Object.assign(plan.periodizationConfig!, {
      sessions_per_week: 2, sessions_completed_this_week: 1,
      weekly_session_feedback: [{
        ejercicio: workout.nombre, estimulo: 'good', recuperacion: 'recovered', fecha: workout.fecha,
      }],
    });
    const result = autoRegulatePlanForNextWeek(plan, [feedback], { guided: true })!;
    expect(exercise(result).variables[WORK_SETS]).toBe('3');
    expect(result.periodizationConfig?.pending_volume_proposals).toBeUndefined();
  });

  it('mantiene las series vigentes y permite aprobar, editar o mantener una propuesta', () => {
    const current = autoRegulatePlanForNextWeek(makePlan(), [feedback], { guided: true })!;
    const [proposal] = current.periodizationConfig!.pending_volume_proposals!;
    expect(exercise(current).variables[WORK_SETS]).toBe('3');
    expect(proposal.reason).toContain('estímulo bueno y recuperación completa');
    expect(proposal.changes[0]).toMatchObject({ fromSets: '3', variables: { [WORK_SETS]: '4' } });
    const approved = reviewVolumeProposal(current, proposal.id, { type: 'approve' });
    expect(exercise(approved).variables[WORK_SETS]).toBe('4');
    expect(exercise(approved).volume_adjustment_note).toContain('El entrenador aprobó');
    expect(approved.periodizationConfig.pending_volume_proposals).toEqual([]);
    const edited = reviewVolumeProposal(current, proposal.id, { type: 'edit', sets: [5] });
    expect(exercise(edited).variables[WORK_SETS]).toBe('5');
    expect(exercise(edited).variables.peso).toBe(exercise(current).variables.peso);
    const kept = reviewVolumeProposal(current, proposal.id, { type: 'keep' });
    expect(exercise(kept).variables[WORK_SETS]).toBe('3');
    expect(kept.periodizationConfig.pending_volume_proposals).toEqual([]);
    exercise(current).variables[WORK_SETS] = '6';
    expect(() => reviewVolumeProposal(current, proposal.id, { type: 'approve' })).toThrow('prescripción cambió');
  });

  it('somete la descarga programada a revisión y conserva series y RIR hasta aprobar', () => {
    const plan = makePlan();
    plan.periodizationConfig!.semana_actual = 4;
    const guided = autoRegulatePlanForNextWeek(plan, [workout], { guided: true })!;
    const [proposal] = guided.periodizationConfig!.pending_volume_proposals!;
    expect(proposal.kind).toBe('deload');
    expect(proposal.reason).toContain('semana 4 de 4');
    expect(exercise(guided).variables).toMatchObject({ [WORK_SETS]: '3', rir: '3' });
    const approved = reviewVolumeProposal(guided, proposal.id, { type: 'approve' });
    expect(exercise(approved).variables).toMatchObject({ [WORK_SETS]: '2', rir: '4' });
    const independent = autoRegulatePlanForNextWeek(plan, [workout])!;
    expect(exercise(independent).variables).toMatchObject({ [WORK_SETS]: '2', rir: '4' });
    expect(exercise(independent).volume_adjustment_note).toContain('Descarga programada');
  });

  it('requiere señales de varios ejercicios si la mayoría no entregó feedback', () => {
    const plan = makePlan();
    exercise(plan).variables[WORK_SETS] = '6';
    const day = plan.trainingDays![0];
    day.exercises.push(
      { id: 'back', nombre: 'Remo', variables: { [WORK_SETS]: '3' } },
      { id: 'chest', nombre: 'Press banca', variables: { [WORK_SETS]: '3' } },
    );
    const result = autoRegulatePlanForNextWeek(plan, [{ ...feedback, feedback_recuperacion: 'sore' }], { guided: true })!;
    const [proposal] = result.periodizationConfig!.pending_volume_proposals!;
    expect(proposal.kind).toBe('volume');
    expect(proposal.changes).toHaveLength(1);
    expect(proposal.changes[0].variables[WORK_SETS]).toBe('5');
  });
});
