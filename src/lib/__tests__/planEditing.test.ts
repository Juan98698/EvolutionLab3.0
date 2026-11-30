import { describe, expect, it } from 'vitest';
import { createPlanVariables, updatePlanDay, updatePlanExercise } from '../planEditing';
import type { TrainingDay } from '../../types/database.types';

describe('shared plan editor rules', () => {
  it('preserves the existing defaults for both editors and returns fresh variables', () => {
    const coach = createPlanVariables('coach');
    const athlete = createPlanVariables('athlete');
    expect(coach.find(variable => variable.id === 'descanso')?.defaultValue).toBe('120');
    expect(athlete.find(variable => variable.id === 'descanso')?.defaultValue).toBe('2');
    expect(athlete.filter(variable => variable.id !== 'descanso')).toEqual(coach.filter(variable => variable.id !== 'descanso'));
    coach[0].defaultValue = 'changed';
    expect(createPlanVariables('coach')[0].defaultValue).toBe('2');
  });

  it('edits the selected exercise without mutating the plan or losing superset settings', () => {
    const days: TrainingDay[] = [
      { id: 'first', name: 'Fuerza', exercises: [
        { id: 'press', nombre: 'Press', variables: { peso: '80' }, block_id: 'a', transition_rest: 6, block_rest: 90 },
        { id: 'row', nombre: 'Remo', variables: { peso: '60' }, block_id: 'a', transition_rest: 6, block_rest: 90 },
      ] },
      { id: 'second', name: 'Movilidad', exercises: [] },
    ];
    const edited = updatePlanExercise(days, 'first', 'row', exercise => ({
      ...exercise, variables: { ...exercise.variables, peso: '62.5' },
    }));
    expect(edited[0].exercises[0]).toBe(days[0].exercises[0]);
    expect(edited[1]).toBe(days[1]);
    expect(edited[0].exercises[1]).toMatchObject({ variables: { peso: '62.5' }, block_id: 'a', transition_rest: 6, block_rest: 90 });
    expect(days[0].exercises[1].variables.peso).toBe('60');
    expect(updatePlanDay(edited, 'first', day => ({ ...day, name: 'Fuerza A' }))[0]).toMatchObject({ name: 'Fuerza A' });
  });
});
