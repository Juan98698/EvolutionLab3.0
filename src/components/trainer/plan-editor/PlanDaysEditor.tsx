import { Fragment, Suspense, useMemo, useState } from 'react';
import type { EjercicioGlobal, Exercise, GlobalVariable, PeriodizationConfig, TrainingDay } from '../../../types/database.types';
import { computeBlockTags } from '../../../lib/exerciseBlockUtils';
import { isFunctionalExercise } from '../../../lib/exerciseUtils';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { detectPatternFromExerciseName } from '../../../lib/strengthThresholds';
import { getThresholdsForMuscleGroup } from '../../../lib/volumeThresholds';
import { ErrorBoundary } from '../../common/ErrorBoundary';
import { PlanExerciseCard, type ExerciseMediaField } from './PlanExerciseCard';
import { PlanSupersetHeader, PlanSupersetPicker, type BlockRestSettings } from './PlanSupersetControls';
import { parsePlanQuantity } from './planEditorFormatting';

const PlanDayVolumeChart = lazyWithRetry(() => import('./PlanDayVolumeChart'));

interface Props {
  trainingDays: TrainingDay[];
  activeTab: number;
  globalCatalog: EjercicioGlobal[];
  loadingCatalog: boolean;
  onSearchExercises: () => void;
  globalVariables: GlobalVariable[];
  periodizationConfig?: PeriodizationConfig;
  weeklyTargets: Record<string, number>;
  exerciseHistory: Record<string, unknown>;
  onSelectDay: (index: number) => void;
  onAddDay: () => void;
  onRenameDay: (dayId: string, name: string) => void;
  onRemoveDay: (dayId: string) => void;
  onAddExercise: (dayId: string) => void;
  onRemoveExercise: (dayId: string, exerciseId: string) => void;
  onExerciseChange: (dayId: string, exerciseId: string, field: keyof Exercise, value: string) => void;
  onVariableChange: (dayId: string, exerciseId: string, variableId: string, value: string) => void;
  onUpload: (dayId: string, exerciseId: string, field: ExerciseMediaField, file: File | null) => void;
  onOpenProgression: (dayId: string, exerciseId: string, template: string) => void;
  onRevertProgression: (dayId: string, exerciseId: string) => void;
  onLink: (dayId: string, exerciseId: string, targetId: string) => boolean;
  onUngroup: (dayId: string, blockId: string) => void;
  onAdjustRest: (dayId: string, blockId: string, settings: BlockRestSettings) => void;
}

export function PlanDaysEditor({
  trainingDays, activeTab, globalCatalog, loadingCatalog, onSearchExercises, globalVariables, periodizationConfig, weeklyTargets, exerciseHistory,
  onSelectDay, onAddDay, onRenameDay, onRemoveDay, onAddExercise, onRemoveExercise, onExerciseChange, onVariableChange,
  onUpload, onOpenProgression, onRevertProgression, onLink, onUngroup, onAdjustRest,
}: Props) {
  const [volumeChartOpen, setVolumeChartOpen] = useState(false);
  const [supersetMenuId, setSupersetMenuId] = useState<string | null>(null);
  const [progressionMenuId, setProgressionMenuId] = useState<string | null>(null);
  const day = trainingDays[activeTab] ?? trainingDays[0];
  const exercises = day?.exercises;

  const { blockTags, membersByBlock } = useMemo(() => {
    const membersByBlock = new Map<string, Exercise[]>();
    for (const exercise of exercises || []) {
      if (!exercise.block_id) continue;
      const members = membersByBlock.get(exercise.block_id) || [];
      members.push(exercise);
      membersByBlock.set(exercise.block_id, members);
    }
    return { blockTags: computeBlockTags(exercises || []), membersByBlock };
  }, [exercises]);

  const level = periodizationConfig?.nivel_atleta;
  const objective = periodizationConfig?.objetivo;
  const weeklyVolume = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const day of trainingDays) {
      for (const exercise of day?.exercises || []) {
        const series = parsePlanQuantity(exercise.variables?.['series de trabajo'] || exercise.variables?.series);
        if (objective === 'fuerza') {
          const pattern = detectPatternFromExerciseName(exercise.nombre || '');
          if (!pattern) continue;
          const reps = parsePlanQuantity(exercise.variables?.repeticiones || exercise.variables?.reps);
          totals[pattern] = (totals[pattern] || 0) + series * reps;
        } else if (!isFunctionalExercise(exercise)) {
          const group = getThresholdsForMuscleGroup(exercise.grupo_muscular || '', level, objective).gm;
          totals[group] = (totals[group] || 0) + series;
        }
      }
    }
    return totals;
  }, [trainingDays, objective, level]);
  const prescription = { globalVariables, periodizationConfig, weeklyVolume, weeklyTargets };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '12px' }}>
        <h2 style={{ fontFamily: 'var(--text-title-family)', fontSize: 'var(--text-title-size)', fontWeight: 'var(--text-title-weight)', letterSpacing: 'var(--text-title-spacing)', textTransform: 'var(--text-title-transform)', margin: 0, color: 'var(--theme-primary)' }}>DÍAS DE ENTRENAMIENTO PROGRAMADOS</h2>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={onAddDay}
          style={{
            fontSize: '12px',
            padding: '8px 16px',
            height: 'auto',
            fontFamily: "'Inter', sans-serif",
            fontWeight: 700,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px'
          }}
        >
          ➕ Añadir Nuevo Día
        </button>
      </div>

      {/* DAY TABS BAR (Igual que en el perfil del cliente) */}
      {trainingDays.length > 0 && (
        <div className="day-tabs-bar" style={{ display: 'flex', flexWrap: 'nowrap', overflowX: 'auto', WebkitOverflowScrolling: 'touch', scrollbarWidth: 'none', gap: '6px', marginBottom: '20px', padding: '6px 8px', background: 'var(--theme-card-bg)', border: '1px solid var(--theme-border)', borderRadius: '12px', backdropFilter: 'none', WebkitBackdropFilter: 'none' }}>
          {trainingDays.map((day, idx) => {
            const dayName = (day.name || `Día ${idx + 1}`).trim();
            const shortName = dayName.length > 28 ? dayName.substring(0, 25) + '…' : dayName;
            return (
              <button
                key={day.id}
                type="button"
                className={`day-tab-btn${activeTab === idx ? ' active' : ''}`}
                onClick={() => onSelectDay(idx)}
                style={{
                  fontFamily: "'Inter',sans-serif",
                  fontSize: '12px',
                  fontWeight: 600,
                  padding: '8px 16px',
                  borderRadius: '8px',
                  border: 'none',
                  transition: 'all 0.2s',
                  cursor: 'pointer'
                }}
              >
                {shortName}
              </button>
            );
          })}
        </div>
      )}

      {day ? (
        <div key={day.id} className="day-card tab-content-enter">
          <div className="day-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
            <div className="day-title" style={{ flexGrow: 1 }}>
              <input
                type="text"
                className="day-name-input"
                value={day.name}
                onChange={(e) => onRenameDay(day.id, e.target.value)}
                style={{
                  fontFamily: "'Inter', sans-serif",
                  fontSize: '1.2rem',
                  fontWeight: 700,
                  background: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                  borderRadius: '8px',
                  color: 'white',
                  padding: '4px 8px',
                  width: '100%',
                  maxWidth: '300px'
                }}
              />
            </div>

            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <button
                type="button"
                onClick={() => setVolumeChartOpen(open => !open)}
                aria-expanded={volumeChartOpen}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '8px 14px',
                  borderRadius: '8px',
                  background: volumeChartOpen ? 'rgba(255, 126, 46, 0.15)' : 'rgba(255, 255, 255, 0.04)',
                  border: `1px solid ${volumeChartOpen ? 'rgba(255, 126, 46, 0.35)' : 'rgba(255, 255, 255, 0.08)'}`,
                  color: volumeChartOpen ? 'var(--theme-primary)' : 'rgba(255, 255, 255, 0.8)',
                  fontSize: '12px',
                  fontWeight: 700,
                  fontFamily: "'Inter', sans-serif",
                  cursor: 'pointer',
                  transition: 'all 0.2s',
                  textTransform: 'none',
                  letterSpacing: '0'
                }}
              >
                📊 {volumeChartOpen ? 'Ocultar Simetría' : 'Ver Simetría'}
              </button>

              <button
                type="button"
                className="btn-remove-day"
                onClick={() => onRemoveDay(day.id)}
                style={{ display: 'inline-flex', alignItems: 'center' }}
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: '6px', verticalAlign: '-1px' }}>
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                </svg>
                Eliminar día
              </button>
            </div>
          </div>

          {volumeChartOpen && (
            <ErrorBoundary label="Simetría de volumen">
              <Suspense fallback={<p role="status">Cargando simetría de volumen…</p>}>
                <PlanDayVolumeChart day={day} />
              </Suspense>
            </ErrorBoundary>
          )}

          <div className="exercises-list">
            {day.exercises.map((ex, index) => {
              const blockId = ex.block_id;
              const members = blockId ? membersByBlock.get(blockId) : undefined;
              const isFirstInBlock = Boolean(blockTags[ex.id] && members?.[0] === ex);
              const ungroup = () => {
                if (!blockId) return;
                onUngroup(day.id, blockId);
                setSupersetMenuId(null);
              };
              return (
                <Fragment key={ex.id}>
                  {isFirstInBlock && members && blockId && (
                    <PlanSupersetHeader
                      members={members}
                      blockTags={blockTags}
                      offset={index > 0}
                      onAdjustRest={settings => onAdjustRest(day.id, blockId, settings)}
                      onUngroup={ungroup}
                    />
                  )}
                  <PlanExerciseCard
                    ex={ex}
                    dayId={day.id}
                    index={index}
                    tag={blockTags[ex.id]}
                    isFirstInBlock={isFirstInBlock}
                    globalCatalog={globalCatalog}
                    loadingCatalog={loadingCatalog}
                    onSearchExercises={onSearchExercises}
                    prescription={prescription}
                    progressionOpen={progressionMenuId === ex.id}
                    hasProgressionHistory={Boolean(exerciseHistory[day.id + '_' + ex.id])}
                    supersetPicker={
                      <PlanSupersetPicker
                        ex={ex}
                        exercises={day.exercises}
                        blockTags={blockTags}
                        open={supersetMenuId === ex.id}
                        onToggle={() => setSupersetMenuId(id => id === ex.id ? null : ex.id)}
                        onLink={targetId => {
                          if (onLink(day.id, ex.id, targetId)) setSupersetMenuId(null);
                        }}
                        onUngroup={ungroup}
                      />
                    }
                    onField={(field, value) => onExerciseChange(day.id, ex.id, field, value)}
                    onVariable={(variableId, value) => onVariableChange(day.id, ex.id, variableId, value)}
                    onFile={(field, file) => onUpload(day.id, ex.id, field, file)}
                    onToggleProgression={() => setProgressionMenuId(id => id === ex.id ? null : ex.id)}
                    onSelectProgression={template => {
                      setProgressionMenuId(null);
                      onOpenProgression(day.id, ex.id, template);
                    }}
                    onRevertProgression={() => onRevertProgression(day.id, ex.id)}
                    onRemove={() => onRemoveExercise(day.id, ex.id)}
                  />
                </Fragment>
              );
            })}
          </div>

          <div className="exercise-actions" style={{ marginTop: '15px' }}>
            <button
              type="button"
              className="btn-sm btn-add-ex"
              onClick={() => onAddExercise(day.id)}
            >
              ➕ Añadir ejercicio
            </button>
          </div>
        </div>
      ) : (
        <div style={{ textAlign: 'center', padding: '40px', background: 'var(--theme-card-bg)', border: '1px solid var(--theme-border)', borderRadius: '16px' }}>
          <p style={{ color: '#a4b0a8' }}>Aún no hay días de entrenamiento creados. Agrega uno para empezar a estructurar la rutina.</p>
        </div>
      )}
    </div>
  );
}
