import { memo, useId } from 'react';
import { kgToLbs, lbsToKg } from '../../lib/exerciseUtils';
import type { SeriesEntry } from '../../lib/workoutDraft';
import type { WorkoutSeriesField } from '../../hooks/useWorkoutSeries';

interface Props {
  exerciseId: string;
  index: number;
  series: SeriesEntry;
  functional?: boolean;
  unit: 'kg' | 'lbs';
  suggestedWeight: string;
  suggestedReps: number;
  saving: boolean;
  next?: boolean;
  onChange: (exerciseId: string, index: number, field: WorkoutSeriesField, value: string) => void;
  onDone: (exerciseId: string, index: number) => void;
}

interface StepperProps {
  id: string;
  label: string;
  accessibleName: string;
  value: string | number;
  placeholder: string;
  inputMode: 'decimal' | 'numeric';
  disabled: boolean;
  onChange: (value: string) => void;
  controls?: { decrease: () => void; increase: () => void; decreaseName: string; increaseName: string; step: string };
}

function SessionStepper({ id, label, accessibleName, value, placeholder, inputMode, disabled, onChange, controls }: StepperProps) {
  return <div className="active-session-series-field">
    <label className="active-session-field-label" htmlFor={id}>{label}</label>
    <div className={`active-session-stepper${controls ? '' : ' active-session-stepper--plain'}`}>
      <input id={id} type="text" inputMode={inputMode} pattern={inputMode === 'numeric' ? '[0-9]*' : undefined}
        className={`active-session-input${disabled ? ' done' : ''}`} value={value} placeholder={placeholder}
        onChange={event => onChange(inputMode === 'decimal' ? event.target.value.replace(',', '.') : event.target.value)}
        disabled={disabled} aria-label={accessibleName} autoComplete="off" />
      {controls && <>
        <button type="button" className="active-session-adjust active-session-adjust--decrease" disabled={disabled} onClick={controls.decrease} aria-label={controls.decreaseName}>−{controls.step}</button>
        <button type="button" className="active-session-adjust active-session-adjust--increase" disabled={disabled} onClick={controls.increase} aria-label={controls.increaseName}>+{controls.step}</button>
      </>}
    </div>
  </div>;
}

export const SessionSeriesRow = memo(function SessionSeriesRow({ exerciseId, index, series, functional, unit, suggestedWeight, suggestedReps, saving, next, onChange, onDone }: Props) {
  const weightId = useId();
  const repsId = useId();
  const number = index + 1;
  const weightSuggestion = unit === 'lbs' && suggestedWeight ? String(kgToLbs(suggestedWeight.replace(',', '.'))) : suggestedWeight || '—';
  const adjustWeight = (direction: number) => {
    const step = unit === 'lbs' ? 5 : 2.5;
    const base = series.peso !== '' ? parseFloat(series.peso.replace(',', '.'))
      : unit === 'lbs' ? kgToLbs(suggestedWeight.replace(',', '.') || 0) : parseFloat(suggestedWeight.replace(',', '.')) || 0;
    onChange(exerciseId, index, 'peso', String(Math.max(0, Math.round((base + direction * step) * 10) / 10)));
  };
  const adjustReps = (direction: number) => {
    const base = parseInt(String(series.reps), 10) || suggestedReps || 10;
    onChange(exerciseId, index, 'reps', String(direction < 0 ? Math.max(1, base - 1) : Math.min(100, base + 1)));
  };
  return <div className={`active-session-series-row${series.done ? ' done' : ''}`} data-next-set={next || undefined} role="group" aria-label={`${functional ? 'Ronda' : 'Serie'} ${number}`}>
    <span className="active-session-series-num"><span className="active-session-series-prefix">{functional ? 'Ronda' : 'Serie'} </span>{number}{next && <span className="active-session-next-set">Sigue</span>}</span>
    <div className="active-session-weight-field">
      <SessionStepper id={weightId} label={functional ? 'Carga opcional' : `Peso (${unit})`} accessibleName={`Peso serie ${number}`}
        value={series.peso} placeholder={weightSuggestion} inputMode="decimal" disabled={series.done} onChange={value => onChange(exerciseId, index, 'peso', value)}
        controls={functional ? undefined : { decrease: () => adjustWeight(-1), increase: () => adjustWeight(1), decreaseName: `Reducir peso serie ${number}`, increaseName: `Aumentar peso serie ${number}`, step: unit === 'lbs' ? '5' : '2.5' }} />
      {unit === 'lbs' && series.peso && !isNaN(parseFloat(series.peso)) && parseFloat(series.peso) > 0 && <span className="active-session-weight-equivalent">≈ {lbsToKg(series.peso)} kg</span>}
    </div>
    <div className="active-session-reps-field">
      <SessionStepper id={repsId} label={functional ? 'Trabajo / Reps' : 'Repeticiones'} accessibleName={`Reps serie ${number}`}
        value={series.reps ?? ''} placeholder={String(suggestedReps || '—')} inputMode="numeric" disabled={series.done} onChange={value => onChange(exerciseId, index, 'reps', value)}
        controls={{ decrease: () => adjustReps(-1), increase: () => adjustReps(1), decreaseName: `Reducir repeticiones serie ${number}`, increaseName: `Aumentar repeticiones serie ${number}`, step: '' }} />
    </div>
    <button type="button" className={`active-session-check-btn${series.done ? ' done' : ''}`} onClick={() => onDone(exerciseId, index)} disabled={saving}
      aria-label={series.done ? `Desmarcar serie ${number}` : `Marcar serie ${number} como completada`}>{series.done ? '✓' : '○'}</button>
  </div>;
});
