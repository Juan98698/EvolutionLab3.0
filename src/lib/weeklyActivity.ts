import type { LocalSesion } from '../types/database.types';

function localDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** Count session identities, not exercise rows, within the current local week. */
export function getWeeklyActivity(sessions: Pick<LocalSesion, 'id' | 'operation_id' | 'fecha'>[], now = new Date()) {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
  const start = localDateKey(monday);
  const today = localDateKey(now);
  const identities = new Set<string>();
  const dates = new Set<string>();
  for (const session of sessions) {
    const key = session.fecha.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || key < start || key > today) continue;
    const [year, month, day] = key.split('-').map(Number);
    if (localDateKey(new Date(year, month - 1, day)) !== key) continue;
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
