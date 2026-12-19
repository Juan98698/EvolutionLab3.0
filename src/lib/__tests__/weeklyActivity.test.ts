import { describe, expect, it } from 'vitest';
import { getWeeklyActivity, getWeeklyAdherence } from '../weeklyActivity';
import type { PlanData, TrainingDay } from '../../types/database.types';

describe('weekly activity', () => {
  it('counts distinct workouts on one day and deduplicates offline acknowledgements', () => {
    const activity = getWeeklyActivity([
      { id: 'offline', operation_id: 'same-workout', fecha: '2026-11-09' },
      { id: 'server', operation_id: 'same-workout', fecha: '2026-11-09' },
      { id: 'second-workout', fecha: '2026-11-09' },
    ], new Date(2026, 10, 10, 12));
    expect(activity.count).toBe(2);
    expect(activity.days.filter(day => day.completed).map(day => day.key)).toEqual(['2026-11-09']);
  });
  it('keeps Sunday in the same week and excludes old, future and invalid records', () => {
    const activity = getWeeklyActivity([
      { id: 1, fecha: '2026-11-08' }, { id: 2, fecha: '2026-11-15' },
      { id: 3, fecha: '2026-11-16' }, { id: 4, fecha: 'invalid' },
    ], new Date(2026, 10, 15, 23));
    expect(activity.count).toBe(1);
    expect(activity.days[0].key).toBe('2026-11-09');
    expect(activity.days[6]).toEqual({ key: '2026-11-15', completed: true });
  });
  it('handles a local week across the year boundary without shifting date-only values', () => {
    const activity = getWeeklyActivity([
      { id: 1, fecha: '2026-12-28' }, { id: 2, fecha: '2027-01-01' }, { id: 3, fecha: '2027-01-02' },
    ], new Date(2027, 0, 1, 12));
    expect(activity.count).toBe(2);
    expect(activity.days[0].key).toBe('2026-12-28');
    expect(activity.days[6].key).toBe('2027-01-03');
  });
});

describe('weekly adherence', () => {
  const now = new Date(2026, 11, 17, 12);
  const workout: TrainingDay = {
    id: 'a', name: 'Día A', exercises: [{ id: 'e', nombre: 'Sentadilla', variables: {} }],
  };
  const plan: PlanData = {
    trainingDays: [workout, { id: 'b', name: 'Día vacío', exercises: [] }],
    weekdayMapping: { '1': 0, '3': 1, '4': 0, '5': 8, '0': 0, '2': -1 },
  };

  it('counts valid scheduled days and distinct registered sessions up to today', () => {
    const sessions = [
      { id: 1, operation_id: 'same-session', fecha: '2026-12-14' },
      { id: 'synced', operation_id: 'same-session', fecha: '2026-12-14' },
      { id: 'moved-session', fecha: '2026-12-15' },
      { id: 'morning', fecha: '2026-12-17' },
      { id: 'evening', fecha: '2026-12-17' },
      { id: 'previous-week', fecha: '2026-12-13' },
      { id: 'future', fecha: '2026-12-20' },
    ];

    expect(getWeeklyAdherence(sessions, plan, now)).toEqual({
      completed: 4, planned: 3, weekStart: '2026-12-14', weekEnd: '2026-12-20',
    });
  });

  it('uses the active microcycle and excludes days before the plan starts', () => {
    const started: PlanData = {
      ...plan, portada: { startDate: '2026-12-16' },
      weekdayMapping: { '1': 0, '4': 1, '0': 0 },
      periodizationConfig: { enabled: true, semana_actual: 2 },
      microcycles: [
        { weekNumber: 1, isCompleted: true, trainingDays: [workout] },
        { weekNumber: 2, isCompleted: false, trainingDays: [workout, workout] },
      ],
    };

    expect(getWeeklyAdherence([
      { id: 'before', fecha: '2026-12-14' },
      { id: 'after', fecha: '2026-12-17' },
    ], started, now)).toMatchObject({ completed: 1, planned: 2 });
  });

  it('uses the weekly target or the nonempty workouts of a plan without fixed days', () => {
    const history = [{ id: 'done', fecha: '2026-12-17' }];
    const flexible: PlanData = { ...plan, weekdayMapping: { '0': -1, '1': -1, '2': -1 } };
    expect(getWeeklyAdherence(history, flexible, now)).toMatchObject({ completed: 1, planned: 1 });
    expect(getWeeklyAdherence(history, {
      ...flexible, periodizationConfig: { enabled: true, sessions_per_week: 4 },
    }, now)).toMatchObject({ completed: 1, planned: 4 });
  });

  it('keeps the planned count at zero when the plan is missing, empty, or starts next week', () => {
    const history = [{ id: 'done', fecha: '2026-12-17' }];
    expect(getWeeklyAdherence(history, null, now)).toMatchObject({ completed: 1, planned: 0 });
    expect(getWeeklyAdherence(history, { trainingDays: [] }, now))
      .toMatchObject({ completed: 1, planned: 0 });
    expect(getWeeklyAdherence(history, { ...plan, portada: { startDate: '2026-12-21' } }, now))
      .toMatchObject({ completed: 0, planned: 0 });
    expect(getWeeklyAdherence(history, { ...plan, weekdayMapping: {}, portada: { startDate: '2026-12-21' } }, now))
      .toMatchObject({ completed: 0, planned: 0 });
  });
});
