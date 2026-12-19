import type { LocalSesion, PlanData } from '../types/database.types';

function localDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

type SessionIdentity = Pick<LocalSesion, 'id' | 'operation_id' | 'fecha'>;

function isLocalDateKey(key: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const [year, month, day] = key.split('-').map(Number);
  return localDateKey(new Date(year, month - 1, day)) === key;
}

/** Count session identities, not exercise rows, within the current local week. */
export function getWeeklyActivity(sessions: SessionIdentity[], now = new Date()) {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
  const start = localDateKey(monday);
  const today = localDateKey(now);
  const identities = new Set<string>();
  const dates = new Set<string>();
  for (const session of sessions) {
    const key = session.fecha.slice(0, 10);
    if (key < start || key > today || !isLocalDateKey(key)) continue;
    const identity = session.operation_id || String(session.id);
    if (identities.has(identity)) continue;
    identities.add(identity);
    dates.add(key);
  }
  return {
    count: identities.size,
    days: Array.from({ length: 7 }, (_, index) => {
      const date = new Date(monday);
      date.setDate(date.getDate() + index);
      return { key: localDateKey(date), completed: dates.has(localDateKey(date)) };
    }),
  };
}

/** Compare this week's registered sessions with the active plan's assigned weekdays. */
export function getWeeklyAdherence(sessions: SessionIdentity[], plan: PlanData | null, now = new Date()) {
  const planStart = plan?.portada?.startDate?.slice(0, 10) ?? '';
  const start = isLocalDateKey(planStart) ? planStart : '';
  const activity = getWeeklyActivity(start ? sessions.filter(session => session.fecha.slice(0, 10) >= start) : sessions, now);

  const activeWeek = plan?.periodizationConfig?.semana_actual || 1;
  const activeMicrocycle = plan?.microcycles?.find(week => week.weekNumber === activeWeek);
  const trainingDays = activeMicrocycle?.trainingDays ?? plan?.trainingDays ?? [];
  const scheduled = activity.days.filter((_, index) => {
    // Activity starts on Monday. Plan keys follow Date.getDay(), where Sunday is zero.
    const slot: unknown = plan?.weekdayMapping?.[String((index + 1) % 7)];
    if (typeof slot !== 'number' && (typeof slot !== 'string' || !/^\d+$/.test(slot))) return false;
    const dayIndex = Number(slot);
    return Number.isInteger(dayIndex) && dayIndex >= 0 && Boolean(trainingDays[dayIndex]?.exercises?.length);
  });
  const weekEnd = activity.days[6].key;
  let planned = 0;
  if (scheduled.length > 0) {
    planned = scheduled.filter(({ key }) => key >= start).length;
  } else if (start <= weekEnd) {
    const weeklyTarget = plan?.periodizationConfig?.sessions_per_week ?? 0;
    planned = Number.isSafeInteger(weeklyTarget) && weeklyTarget > 0
      ? weeklyTarget
      : trainingDays.filter(day => day?.exercises?.length).length;
  }

  return {
    completed: activity.count,
    planned,
    weekStart: activity.days[0].key,
    weekEnd,
  };
}
