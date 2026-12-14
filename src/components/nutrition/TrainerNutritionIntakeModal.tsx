import { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { useModalA11y } from '../../hooks/useModalA11y';
import { formatIntakeDate, intakeDateKey, intakeDateOffset, intakeWeekStart, type IntakeRecord } from '../../lib/nutritionIntake';
import { fetchNutritionIntake } from '../../lib/nutritionIntakeStore';
import { NutritionIntakeEntries } from './NutritionIntakeJournal';

export function TrainerNutritionIntakeModal({ athleteId, athleteName, onClose }: {
  athleteId: string; athleteName: string; onClose: () => void;
}) {
  const titleId = useId();
  const ref = useModalA11y({ isOpen: true, onClose, preventScroll: true });
  const today = intakeDateKey();
  const currentWeek = intakeWeekStart(today);
  const [week, setWeek] = useState(currentWeek);
  const [version, refresh] = useState(0);
  const [result, setResult] = useState<{ week: string; version: number; records: IntakeRecord[] | null }>();
  const lastDay = intakeDateOffset(week, 6);
  const lastVisibleDay = lastDay > today ? today : lastDay;

  useEffect(() => {
    const controller = new AbortController();
    void fetchNutritionIntake(athleteId, week, lastVisibleDay, controller.signal).then(
      records => { if (!controller.signal.aborted) setResult({ week, version, records }); },
      () => { if (!controller.signal.aborted) setResult({ week, version, records: null }); },
    );
    return () => controller.abort();
  }, [athleteId, week, lastVisibleDay, version]);

  const active = result?.week === week && result.version === version ? result : undefined;
  const days = Array.from({ length: 7 }, (_, index) => intakeDateOffset(week, index)).filter(date => date <= today);
  return createPortal(
    <div className="modal-overlay modal-overlay-enter open nutrition-intake-overlay">
      <div className="modal-box modal-enter nutrition-intake-modal" ref={ref} role="dialog" aria-modal="true"
        aria-labelledby={titleId} tabIndex={-1}>
        <div className="nutrition-intake-actions">
          <h3 id={titleId}>Consumo semanal</h3>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cerrar</button>
        </div>
        <p>{athleteName}</p>
        <div className="nutrition-intake-actions">
          <button type="button" className="btn btn-ghost" onClick={() => setWeek(intakeDateOffset(week, -7))}>Semana anterior</button>
          <button type="button" className="btn btn-ghost" disabled={week >= currentWeek}
            onClick={() => setWeek(intakeDateOffset(week, 7))}>Semana siguiente</button>
          <button type="button" className="btn btn-ghost" onClick={() => refresh(value => value + 1)}>Actualizar</button>
        </div>
        <p>Del {formatIntakeDate(week)} al {formatIntakeDate(lastDay)}</p>
        {!active ? <p role="status">Cargando consumo semanal…</p> :
          active.records === null ? <p role="alert">No se pudo consultar el consumo. Intenta actualizar.</p> :
            days.map(date => (
              <section key={date} className="nutrition-intake-summary" aria-label={formatIntakeDate(date)}>
                <h4>{formatIntakeDate(date)}</h4>
                <NutritionIntakeEntries records={active.records!.filter(row => row.fecha === date)} />
              </section>
            ))}
      </div>
    </div>, document.body);
}
