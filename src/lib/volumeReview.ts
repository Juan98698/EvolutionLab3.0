import type { DeloadReviewResult, Exercise, PeriodizationConfig, PlanData, TrainingDay, VolumeChange, VolumeProposal } from '../types/database.types';

export const WORK_SETS = 'series de trabajo';

export function workSets(exercise: Exercise): string {
  return exercise.variables?.[WORK_SETS] || exercise.variables?.series || '3';
}

function changeKey(change: VolumeChange) {
  return JSON.stringify([change.dayId ?? change.dayIndex, change.exerciseId ?? change.exerciseIndex]);
}

/** Proposals store only affected fields so reviewing one leaves other plan edits intact. */
export function volumeChange(
  day: TrainingDay, exercise: Exercise, dayIndex: number, exerciseIndex: number,
  variables: Record<string, string>,
): VolumeChange {
  return {
    dayId: day.id || undefined,
    dayName: day.name || undefined,
    exerciseId: exercise.id || undefined,
    exerciseName: exercise.nombre,
    dayIndex,
    exerciseIndex,
    fromSets: workSets(exercise),
    fromVariables: Object.fromEntries(Object.keys(variables).map(key => [key, exercise.variables?.[key] ?? null])),
    variables,
  };
}

export function queueVolumeProposal(
  config: PeriodizationConfig, kind: VolumeProposal['kind'], reason: string, changes: VolumeChange[],
  { wholeBlock = false, fatigueWeek }: { wholeBlock?: boolean; fatigueWeek?: number } = {},
) {
  if (!changes.length) return;
  const keys = new Set(changes.map(changeKey));
  const pending = config.pending_volume_proposals ?? [];
  const overlapping = (proposal: VolumeProposal) => proposal.changes.some(change => keys.has(changeKey(change)));
  const matches = (proposal: VolumeProposal) => proposal.reason === reason
    && proposal.changes.length === changes.length && proposal.changes.every(change => keys.has(changeKey(change)));
  if (pending.some(matches) || (!wholeBlock && pending.some(overlapping))) return;
  config.pending_volume_proposals = [
    ...pending.filter(proposal => !overlapping(proposal)),
    {
      id: crypto.randomUUID(),
      kind, reason, changes, week: config.semana_actual || 1,
      ...(fatigueWeek === undefined ? {} : { fatigueWeek }),
    },
  ];
}

type VolumeDecision = { type: 'approve' | 'keep' } | { type: 'edit'; sets: number[] };

export function reviewVolumeProposal(
  plan: Pick<PlanData, 'trainingDays' | 'periodizationConfig'>, proposalId: string, decision: VolumeDecision,
) {
  const config = plan.periodizationConfig;
  const pending = config?.pending_volume_proposals ?? [];
  const proposal = pending.find(item => item.id === proposalId);
  if (!config || !proposal) throw new Error('Esta propuesta ya no está pendiente.');
  if (decision.type === 'edit' && (decision.sets.length !== proposal.changes.length
    || decision.sets.some(sets => !Number.isInteger(sets) || sets < 1 || sets > 99))) {
    throw new Error('Ingresa entre 1 y 99 series enteras por ejercicio.');
  }

  const days = plan.trainingDays ?? [];
  const targets = proposal.changes.map(change => {
    const dayIndex = change.dayId ? days.findIndex(day => day.id === change.dayId) : change.dayIndex;
    const exercises = days[dayIndex]?.exercises ?? [];
    const exerciseIndex = change.exerciseId
      ? exercises.findIndex(exercise => exercise.id === change.exerciseId) : change.exerciseIndex;
    const exercise = exercises[exerciseIndex];
    if (!exercise || exercise.nombre.trim().toLowerCase() !== change.exerciseName.trim().toLowerCase()) return null;
    return { dayIndex, exerciseIndex, exercise };
  });
  if (decision.type !== 'keep' && targets.some((target, index) => {
    if (!target) return true;
    const { fromSets, fromVariables, deloadBlockTransition } = proposal.changes[index];
    return (deloadBlockTransition && target.exercise.progression_type !== 'deload')
      || workSets(target.exercise) !== fromSets || Object.entries(fromVariables).some(([key, value]) => (
      key !== WORK_SETS && (target.exercise.variables?.[key] ?? null) !== value
    ));
  })) {
    throw new Error('El ejercicio o su prescripción cambió desde que se creó la propuesta. Elige «Mantener» para cerrar la revisión.');
  }

  const edits = new Map<string, Exercise>();
  const deloadBlockState = { ...config.deloadBlockState };
  targets.forEach((target, index) => {
    if (!target) return;
    const { exercise, dayIndex, exerciseIndex } = target;
    const { variables: changes, deloadBlockTransition } = proposal.changes[index];
    const variables = decision.type === 'keep' ? exercise.variables : {
      ...exercise.variables,
      ...changes,
      ...(decision.type === 'edit' ? { [WORK_SETS]: String(decision.sets[index]) } : {}),
    };
    const reviewed = { ...exercise, variables };
    const label = decision.type === 'keep' ? 'mantuvo la prescripción'
      : decision.type === 'edit' ? 'editó y aplicó la propuesta' : 'aprobó la propuesta';
    const sets = workSets(exercise) === workSets(reviewed) ? '' : ` Series de trabajo de ${workSets(exercise)} a ${workSets(reviewed)}.`;
    reviewed.volume_adjustment_note = `El entrenador ${label}.${sets} ${proposal.reason}`;
    if (deloadBlockTransition && reviewed.progression_type === 'deload') {
      const key = reviewed.nombre.toLowerCase().trim();
      if (deloadBlockTransition === 'start' && decision.type !== 'keep') {
        deloadBlockState[key] = { semanaInicio: config.semana_actual || 1 };
      } else {
        delete deloadBlockState[key];
        delete reviewed.progression_type;
        delete reviewed.progression_params;
      }
    }
    edits.set(`${dayIndex}:${exerciseIndex}`, reviewed);
  });

  const deloadReview: DeloadReviewResult | undefined = proposal.kind === 'deload'
    ? { proposalId: proposal.id, decision: decision.type, reason: proposal.reason } : undefined;

  return {
    trainingDays: days.map((day, dayIndex) => ({
      ...day,
      exercises: day.exercises.map((exercise, exerciseIndex) => edits.get(`${dayIndex}:${exerciseIndex}`) ?? exercise),
    })),
    periodizationConfig: {
      ...config,
      deloadBlockState,
      pending_volume_proposals: pending.filter(item => item.id !== proposalId),
      last_volume_review: proposalId,
      ...(decision.type !== 'keep' && proposal.fatigueWeek !== undefined && proposal.fatigueWeek === config.semana_actual ? {
        mrv_limite_alcanzado: true,
      } : {}),
      has_new_updates: true,
    },
    deloadReview,
  };
}
