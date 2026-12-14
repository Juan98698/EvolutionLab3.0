import { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { useModalA11y } from '../../hooks/useModalA11y';
import { formatIntakeDate, intakeDateKey, intakeDateOffset, intakeWeekStart, type IntakeRecord } from '../../lib/nutritionIntake';
import { fetchNutritionIntake } from '../../lib/nutritionIntakeStore';
import { readActiveNutritionPlan } from '../../lib/nutritionPlanSync';
import { buildNutritionIntakeDay } from '../../lib/nutritionWeeklySummary';
import type { NutritionPlan } from '../../types/nutrition.types';
import { WeeklyIntakeDay } from './WeeklyIntakeDay';

interface WeeklyResult {
  athleteId: string;
  week: string;
  version: number;
  records: IntakeRecord[] | null;
  plan: NutritionPlan | null | undefined;
}

export function TrainerNutritionIntakeModal({ athleteId, athleteName, onClose }: {
  athleteId: string; athleteName: string; onClose: () => void;
}) {
  const titleId = useId();
  const ref = useModalA11y({ isOpen: true, onClose, preventScroll: true });
  const today = intakeDateKey();
  const currentWeek = intakeWeekStart(today);
  const [week, setWeek] = useState(currentWeek);
  const [version, refresh] = useState(0);
  const [result, setResult] = useState<WeeklyResult>();
  const lastDay = intakeDateOffset(week, 6);
  const lastVisibleDay = lastDay > today ? today : lastDay;

  useEffect(() => {
    const controller = new AbortController();
    void Promise.allSettled([
      fetchNutritionIntake(athleteId, week, lastVisibleDay, controller.signal),
      readActiveNutritionPlan(athleteId, controller.signal),
    ]).then(([intake, plan]) => {
      if (controller.signal.aborted) return;
      setResult({ athleteId, week, version, records: intake.status === 'fulfilled' ? intake.value : null,
        plan: plan.status === 'fulfilled' ? plan.value : undefined });
    });
    return () => controller.abort();
  }, [athleteId, week, lastVisibleDay, version]);

  const active = result?.athleteId === athleteId && result.week === week && result.version === version ? result : undefined;
  const days = Array.from({ length: 7 }, (_, index) => intakeDateOffset(week, index)).filter(date => date <= today);
  const records = active?.records;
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
        {!active ? <p role="status">Cargando consumo semanal…</p> : !records
          ? <p role="alert">No se pudo consultar el consumo. Intenta actualizar.</p> : <>
            {active.plan === undefined && <p role="status">No se pudo consultar el plan vigente. Se muestran las porciones guardadas con los registros.</p>}
            {days.map(date => <WeeklyIntakeDay key={date} date={date}
              day={buildNutritionIntakeDay(date, today, active.plan ?? null, records)} />)}
          </>}
      </div>
    </div>, document.body);
}
