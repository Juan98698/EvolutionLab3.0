import type { LocalSesion } from '../../types/database.types';
import { getWeeklyActivity } from '../../lib/weeklyActivity';

const DAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const INITIALS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

export function WeeklyActivity({ sessions, onViewHistory }: { sessions: LocalSesion[]; onViewHistory: () => void }) {
  const activity = getWeeklyActivity(sessions);
  return <aside className="studio-week-card" aria-labelledby="studio-week-title">
    <p className="studio-eyebrow">Tu constancia</p>
    <h2 id="studio-week-title">{activity.count === 0 ? 'Tu primer paso cuenta.' : activity.count === 1 ? 'Una sesión. Un paso más.' : `${activity.count} sesiones. Sigue a tu ritmo.`}</h2>
    <p className="studio-week-caption">{activity.count} {activity.count === 1 ? 'sesión registrada' : 'sesiones registradas'} esta semana</p>
    <ul className="studio-week-days" aria-label="Entrenamientos registrados de lunes a domingo">{activity.days.map((day, index) => <li key={day.key} className={day.completed ? 'studio-week-day--complete' : undefined} aria-label={`${DAYS[index]}: ${day.completed ? 'entrenamiento registrado' : 'sin entrenamiento registrado'}`}>{INITIALS[index]}{day.completed && <span aria-hidden="true" className="studio-week-check">✓</span>}</li>)}</ul>
    <p className="studio-week-note">El progreso también es volver.</p>
    <button type="button" className="studio-text-button" onClick={onViewHistory}>Ver historial <span aria-hidden="true">→</span></button>
  </aside>;
}
