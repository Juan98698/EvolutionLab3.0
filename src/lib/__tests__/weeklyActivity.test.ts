import { describe, expect, it } from 'vitest';
import { getWeeklyActivity } from '../weeklyActivity';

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
