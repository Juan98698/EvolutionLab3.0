import { Link } from 'react-router-dom';
import type { WorkoutDraft } from '../../lib/workoutDraft';

export function WorkoutResume({ draft }: { draft: WorkoutDraft }) {
  const exercise = draft.exercises[draft.currentIdx];
  const nextSet = exercise.series.findIndex(series => !series.done);
  return (
    <section className="workout-resume" aria-labelledby="workout-resume-title">
      <div>
        <h2 id="workout-resume-title">Entrenamiento en curso</h2>
        <p>{exercise.nombre}{nextSet >= 0 ? ` · ${exercise.isFunctional ? 'Ronda' : 'Serie'} ${nextSet + 1}` : ' · Series completadas'}</p>
      </div>
      <Link className="studio-primary" to={`/session/active/${draft.dayIndex}`}>Continuar entrenamiento</Link>
    </section>
  );
}
