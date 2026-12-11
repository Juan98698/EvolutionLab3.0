import type { PropsWithChildren } from 'react';
import type { ActiveExercise, WorkoutDraft } from '../../lib/workoutDraft';
import type { WorkoutSeriesField } from '../../hooks/useWorkoutSeries';
import { SessionSeriesRow } from './SessionSeriesRow';

type WeightUnit = WorkoutDraft['weightUnit'];
interface Props {
  exercise: ActiveExercise;
  nextSetIndex: number;
  unit: WeightUnit;
  saving: boolean;
  onUnitChange: (unit: WeightUnit) => void;
  onChange: (exerciseId: string, index: number, field: WorkoutSeriesField, value: string) => void;
  onDone: (exerciseId: string, index: number) => void;
}

export function WorkoutSeriesPanel({ exercise, nextSetIndex, unit, saving, onUnitChange, onChange, onDone, children }: PropsWithChildren<Props>) {
  const functional = exercise.isFunctional;
  return (
    <div className="active-session-series-container">
      <div className="active-session-series-toolbar">
        <h2>{functional ? 'Tus rondas' : 'Tus series'}</h2>
        {!functional && (
          <div className="active-session-unit-toggle" role="group" aria-label="Unidad de peso">
            <button type="button" onClick={() => onUnitChange('kg')} aria-pressed={unit === 'kg'} aria-label="Seleccionar Kilos">KG</button>
            <button type="button" onClick={() => onUnitChange('lbs')} aria-pressed={unit === 'lbs'} aria-label="Seleccionar Libras">LBS</button>
          </div>
        )}
      </div>
      <div className="active-session-series-header" aria-hidden="true">
        <span className="active-session-col-label">{functional ? 'Ronda' : 'Serie'}</span>
        <span className="active-session-col-label">{functional ? 'Carga opcional' : 'Peso (' + unit + ')'}</span>
        <span className="active-session-col-label">{functional ? 'Trabajo / Reps' : 'Repeticiones'}</span>
        <span className="active-session-col-label">Lista</span>
      </div>
      {/* Each row is controlled by the current exercise and represents a fixed set number. */}
      {exercise.series.map((series, index) => (
        <SessionSeriesRow key={index} exerciseId={exercise.id} index={index} series={series}
          next={index === nextSetIndex} functional={functional} unit={unit} suggestedWeight={exercise.suggestedPeso}
          suggestedReps={exercise.suggestedReps} saving={saving} onChange={onChange} onDone={onDone} />
      ))}
      {children}
    </div>
  );
}
