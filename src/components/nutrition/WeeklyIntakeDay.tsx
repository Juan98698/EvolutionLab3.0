import { formatIntakeDate, formatIntakeServing, isIntakeSubstitution } from '../../lib/nutritionIntake';
import type { buildNutritionIntakeDay } from '../../lib/nutritionWeeklySummary';
import { IntakeMacros } from './NutritionIntakeJournal';

export function WeeklyIntakeDay({ date, day }: { date: string; day: ReturnType<typeof buildNutritionIntakeDay> }) {
  const { portions, hasFullPlan, planned, consumed, recordedCount, missingCount, substitutions, onlyZeroReported } = day;
  const label = formatIntakeDate(date);

  return (
    <section className="nutrition-intake-summary weekly-intake-day" aria-label={label}>
      <h4>{label}</h4>
      <div className="weekly-intake-totals">
        <div role="group" aria-label="Planeado">
          <h5>Planeado</h5>
          {portions.length ? <IntakeMacros totals={planned} /> : <p>{hasFullPlan ? 'Sin alimentos planeados' : 'Plan del día no disponible'}</p>}
          {!hasFullPlan && recordedCount > 0 && <p>Solo lo planeado que quedó guardado con los registros.</p>}
        </div>
        <div role="group" aria-label="Registrado">
          <h5>Registrado</h5>
          {recordedCount ? <IntakeMacros totals={consumed} /> : <p className="weekly-intake-status">Sin registro</p>}
          {onlyZeroReported && <p className="weekly-intake-status">Consumo cero registrado</p>}
          {missingCount > 0 && <p>{missingCount} {missingCount === 1 ? 'porción sin registro' : 'porciones sin registro'}</p>}
          {substitutions > 0 && <p>{substitutions} {substitutions === 1 ? 'sustitución registrada' : 'sustituciones registradas'}</p>}
        </div>
      </div>
      {portions.length > 0 && <details className="weekly-intake-details">
        <summary>Detalle por alimento</summary>
        <ul className="nutrition-intake-entries">
          {portions.map(({ key, meal, planned: portion, intake }) => (
            <li key={key}>
              <div>
                <strong>{meal}</strong>
                <span>Planeado · {formatIntakeServing(portion)} · {portion.nombre}</span>
                {intake ? <>
                  {isIntakeSubstitution(intake) && <span>Sustitución · {intake.referencia.nombre}</span>}
                  <span>Registrado · {formatIntakeServing(intake.consumido)} · {intake.consumido.nombre}</span>
                  {intake.consumido.cantidad === 0 && <span>Consumo cero</span>}
                  <IntakeMacros totals={intake.consumido} />
                </> : <span>Sin registro</span>}
              </div>
            </li>
          ))}
        </ul>
      </details>}
    </section>
  );
}
