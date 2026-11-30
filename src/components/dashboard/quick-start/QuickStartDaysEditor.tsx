import { useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { useConfirm } from '../../../context/ConfirmDialogContext';
import type { LocalDay } from '../../../lib/athleteTemplates';
import { normalizeSearchText } from '../../../lib/exerciseSearch';
import { updatePlanDay, updatePlanExercise } from '../../../lib/planEditing';
import type { EjercicioGlobal, GlobalVariable } from '../../../types/database.types';
import { createDefaultDay, exerciseVariableValue, indexCatalog, newExerciseId, variableKey, type LoadTarget, type ShowToast } from './quickStartPlan';
import { styles } from './quickStartStyles';

const MUSCLE_GROUPS = ['Pecho', 'Espalda', 'Cuádriceps', 'Isquiosurales', 'Hombros', 'Bíceps', 'Tríceps', 'Glúteos', 'Pantorrillas', 'Core', 'Cardio'];

interface Props {
  days: LocalDay[];
  setDays: Dispatch<SetStateAction<LocalDay[]>>;
  globalVars: GlobalVariable[];
  catalog: EjercicioGlobal[];
  loadingCatalog: boolean;
  loadCatalog: () => void;
  onRemoveDay: (index: number) => void;
  onCalculate: (target: LoadTarget) => void;
  showToast: ShowToast;
}

export function QuickStartDaysEditor({
  days, setDays, globalVars, catalog, loadingCatalog, loadCatalog, onRemoveDay, onCalculate, showToast,
}: Props) {
  const confirm = useConfirm();
  const catalogByName = useMemo(() => indexCatalog(catalog), [catalog]);
  const [expandedExercises, setExpandedExercises] = useState<Record<string, boolean>>({});
  const toggleExerciseExpand = (exId: string) => {
    setExpandedExercises((prev) => ({ ...prev, [exId]: !prev[exId] }));
  };

  const updateExerciseVariable = (dayId: string, exId: string, varKey: string, value: string) => {
    setDays(prev => updatePlanExercise(prev, dayId, exId, exercise => ({
      ...exercise,
      variables: { ...exercise.variables, [varKey]: value },
    })));
  };

  const addDay = () => {
    if (days.length >= 7) {
      showToast('Máximo 7 días de entrenamiento', 'info');
      return;
    }
    setDays((prev) => [...prev, createDefaultDay(prev.length)]);
  };

  const removeDay = async (dayId: string) => {
    if (days.length <= 1) {
      showToast('Necesitas al menos 1 día de entrenamiento', 'info');
      return;
    }
    const index = days.findIndex(day => day.id === dayId);
    const hasExercises = days[index]?.exercises.some((e) => e.nombre.trim() !== '');
    if (hasExercises) {
      if (!(await confirm('Este día tiene ejercicios. ¿Seguro que deseas eliminarlo?', { title: 'Eliminar día', confirmText: 'Eliminar', danger: true }))) return;
    }
    setDays((prev) => prev.filter((d) => d.id !== dayId));
    onRemoveDay(index);
  };

  const updateDayName = (dayId: string, name: string) => {
    setDays(prev => updatePlanDay(prev, dayId, day => ({ ...day, name })));
  };

  // ── Exercise Management ───────────────────────────────────────────────────────
  const addExercise = (dayId: string) => {
    setDays(prev => updatePlanDay(prev, dayId, day => ({
      ...day,
      exercises: [...day.exercises, { id: newExerciseId(), nombre: '', grupoMuscular: '', variables: {} }],
    })));
  };

  const removeExercise = (dayId: string, exId: string) => {
    setDays(prev => updatePlanDay(prev, dayId, day => ({
      ...day,
      exercises: day.exercises.filter(exercise => exercise.id !== exId),
    })));
  };

  const updateExerciseName = (dayId: string, exId: string, nombre: string) => {
    const match = catalogByName.get(normalizeSearchText(nombre));
    setDays(prev => updatePlanExercise(prev, dayId, exId, exercise => ({
      ...exercise,
      nombre,
      ...(normalizeSearchText(exercise.nombre) !== normalizeSearchText(nombre) && {
        nombre_original: '', image_url: '', video_url: '', gif_url: '', description: '',
      }),
      grupoMuscular: match ? match.grupo_muscular : exercise.grupoMuscular,
    })));
  };

  const updateExerciseGroup = (dayId: string, exId: string, grupoMuscular: string) => {
    setDays(prev => updatePlanExercise(prev, dayId, exId, exercise => ({ ...exercise, grupoMuscular })));
  };

  return (
    <>
      {/* Datalist for autocomplete */}
      <datalist id="ejerciciosGlobalesList">
        {catalog.map(exercise => (
          <option key={exercise.id} value={exercise.nombre} label={`${exercise.nombre} (${exercise.grupo_muscular})`} />
        ))}
      </datalist>
      {loadingCatalog && <p role="status" style={styles.label}>Cargando sugerencias de ejercicios…</p>}

      {/* Day Cards */}
      {days.map((day, dayIndex) => (
        <div key={day.id} style={styles.dayCard}>
          {/* Day Header */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '14px' }}>
            <span style={{
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              width: '28px', height: '28px', borderRadius: '8px',
              background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)',
              fontSize: '12px', fontWeight: 800, fontFamily: "'Inter', sans-serif",
              color: 'var(--theme-primary)',
            }}>
              {dayIndex + 1}
            </span>
            <input
              type="text"
              value={day.name}
              onChange={(e) => updateDayName(day.id, e.target.value)}
              placeholder={`Día ${dayIndex + 1}`}
              style={{
                ...styles.input,
                flex: 1,
                fontWeight: 700,
                fontSize: '14px',
                fontFamily: "'Inter', sans-serif",
                height: '40px',
              }}
              onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--theme-primary)'; }}
              onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--theme-border)'; }}
            />
            <button
              style={styles.removeDayBtn}
              onClick={() => removeDay(day.id)}
              title="Eliminar día"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="3 6 5 6 21 6" />
                <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                <path d="M10 11v6" />
                <path d="M14 11v6" />
              </svg>
              Eliminar
            </button>
          </div>

          {/* Exercises */}
          <div style={{ marginBottom: '10px' }}>
            <span style={{ ...styles.label, marginBottom: '10px' }}>
              Ejercicios ({day.exercises.length})
            </span>

            {day.exercises.map((ex, exIndex) => {
              const isExpanded = !!expandedExercises[ex.id];
              const group = ex.grupoMuscular || catalogByName.get(normalizeSearchText(ex.nombre))?.grupo_muscular || '';
              return (
                <div key={ex.id} style={{ display: 'flex', flexDirection: 'column', marginBottom: '12px', background: 'rgba(255,255,255,0.01)', border: '1px solid rgba(255,255,255,0.03)', borderRadius: '12px', padding: '10px' }}>
                  <div className="exercise-row-container">
                    {/* Main row: Index and Exercise Name */}
                    <div className="exercise-main-row">
                      <span className="exercise-index-num">
                        {exIndex + 1}
                      </span>

                      <input
                        type="text"
                        list="ejerciciosGlobalesList"
                        placeholder="Nombre del ejercicio"
                        value={ex.nombre}
                        onChange={(e) => updateExerciseName(day.id, ex.id, e.target.value)}
                        className="exercise-name-input"
                        onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--theme-primary)'; loadCatalog(); }}
                        onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--theme-border)'; }}
                      />
                    </div>

                    {/* Controls row: Muscle group select, custom settings cog, delete button */}
                    <div className="exercise-controls-row">
                      <select
                        aria-label="Grupo muscular"
                        value={group}
                        onChange={(e) => updateExerciseGroup(day.id, ex.id, e.target.value)}
                        className="exercise-group-select"
                      >
                        <option value="" style={{ background: '#1a211e' }}>Grupo</option>
                        {group && !MUSCLE_GROUPS.includes(group) && <option value={group}>{group}</option>}
                        {MUSCLE_GROUPS.map((g) => (
                          <option key={g} value={g} style={{ background: '#1a211e' }}>{g}</option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => toggleExerciseExpand(ex.id)}
                        title="Configurar variables individuales"
                         aria-expanded={isExpanded}
                        className={`exercise-settings-btn ${isExpanded ? 'active' : ''}`}
                      >
                        ⚙️
                      </button>

                      <button
                        type="button"
                        className="exercise-delete-btn"
                        onClick={() => removeExercise(day.id, ex.id)}
                        title="Eliminar ejercicio"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <line x1="18" y1="6" x2="6" y2="18" />
                          <line x1="6" y1="6" x2="18" y2="18" />
                        </svg>
                      </button>
                    </div>
                  </div>

                  {/* Expanded custom variables panel */}
                  {isExpanded && (
                    <div style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(90px, 1fr))',
                      gap: '8px',
                      background: 'rgba(0,0,0,0.2)',
                      padding: '10px',
                      borderRadius: '8px',
                      marginTop: '8px',
                      border: '1px solid rgba(255,255,255,0.04)',
                      boxSizing: 'border-box',
                    }}>
                      {globalVars.map((gv) => {
                        const varKey = variableKey(gv);
                        const fieldId = `quick-start-${day.id}-${ex.id}-${encodeURIComponent(gv.id)}`;
                        const isPeso = varKey.includes('peso') || ['load', 'weight', 'carga'].includes(varKey);
                        return (
                          <div key={gv.id} style={{ display: 'flex', flexDirection: 'column' }}>
                            <label htmlFor={fieldId} style={{ fontSize: '12px', color: '#a4b0a8', fontWeight: 700, display: 'block', marginBottom: '4px' }}>
                              {gv.label.toUpperCase()}
                            </label>
                            <div style={{ display: 'flex', gap: '4px', width: '100%' }}>
                              <input
                                type="text"
                                placeholder={gv.defaultValue || 'A definir'}
                                id={fieldId}
                                value={exerciseVariableValue(ex.variables, gv)}
                                onChange={(e) => updateExerciseVariable(day.id, ex.id, varKey, e.target.value)}
                                style={{ ...styles.input, flex: 1, height: '34px', fontSize: '12px', padding: '6px' }}
                              />
                              {isPeso && (
                                <button
                                  type="button"
                                  onClick={() => onCalculate({ dayId: day.id, exId: ex.id, varKey })}
                                  style={{
                                    width: '34px',
                                    height: '34px',
                                    minWidth: '34px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    borderRadius: '8px',
                                    background: 'var(--theme-badge-bg)',
                                    border: '1px solid var(--theme-border)',
                                    color: 'var(--theme-primary)',
                                    cursor: 'pointer',
                                    fontSize: '12px',
                                    padding: 0
                                  }}
                                  title="Calcular peso basado en 1RM"
                                >
                                  🧮
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Add exercise to day */}
          <button
            type="button"
            style={styles.addExBtn}
            onClick={() => addExercise(day.id)}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'rgba(255,255,255,0.08)';
              e.currentTarget.style.color = 'white';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'rgba(255,255,255,0.04)';
              e.currentTarget.style.color = '#a4b0a8';
            }}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            Agregar Ejercicio
          </button>
        </div>
      ))}

      {/* Add Day Button */}
      {days.length < 7 && (
        <button
          type="button"
          style={styles.addDayBtn}
          onClick={addDay}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = 'linear-gradient(135deg, rgba(34, 197, 94, 0.25), rgba(34, 197, 94, 0.1))';
            e.currentTarget.style.borderColor = 'rgba(34, 197, 94, 0.5)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = 'linear-gradient(135deg, rgba(34, 197, 94, 0.15), rgba(34, 197, 94, 0.05))';
            e.currentTarget.style.borderColor = 'rgba(34, 197, 94, 0.3)';
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
          Agregar Día de Entrenamiento
        </button>
      )}
    </>
  );
}
