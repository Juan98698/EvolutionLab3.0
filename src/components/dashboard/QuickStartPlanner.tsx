import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSupabase } from '../../context/SupabaseContext';
import { convertTrainingDaysToLocalDays, type LocalDay } from '../../lib/athleteTemplates';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { canonicalPlanVariableKey, createPlanVariables, PLAN_VARIABLE_DEFINITIONS, updatePlanExercise } from '../../lib/planEditing';
import type { GlobalVariable } from '../../types/database.types';
import AthleteNavbar from '../common/AthleteNavbar';
import { ErrorBoundary } from '../common/ErrorBoundary';
import Toast from '../common/Toast';
import {
  createDefaultDay, fitWeekdayMapping, indexCatalog, readActiveQuickStartPlan,
  REST_WEEK, saveQuickStartPlan, todayISO, variableKey, type LoadTarget, type ShowToast,
} from './quick-start/quickStartPlan';
import { QuickStartDaysEditor } from './quick-start/QuickStartDaysEditor';
import { QuickStartTemplates } from './quick-start/QuickStartTemplates';
import { QuickStartVariables } from './quick-start/QuickStartVariables';
import { styles } from './quick-start/quickStartStyles';
import { useQuickStartCatalog } from './quick-start/useQuickStartCatalog';
import './quick-start/quickStartPlanner.css';

const RMCalculatorModal = lazyWithRetry(() => import('../common/RMCalculatorModal'));

export const QuickStartPlanner: React.FC = () => {
  const { user, profile } = useSupabase();
  return <QuickStartPlanEditor key={user?.id} userId={user?.id ?? null} name={profile?.nombre || ''} validDays={profile?.vigencia_dias || 30} />;
};

function QuickStartPlanEditor({ userId, name, validDays }: { userId: string | null; name: string; validDays: number }) {
  const navigate = useNavigate();
  const [toastState, setToastState] = useState<{ visible: boolean; message: string; type: 'success' | 'error' | 'info' }>({
    visible: false, message: '', type: 'success',
  });
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const navigationTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const showToast: ShowToast = useCallback((message, type = 'success') => {
    clearTimeout(toastTimer.current);
    setToastState({ visible: true, message, type });
    toastTimer.current = setTimeout(() => setToastState(prev => ({ ...prev, visible: false })), 3000);
  }, []);

  const onCatalogError = useCallback(() => showToast('Catálogo no disponible. Puedes escribir el ejercicio manualmente.', 'info'), [showToast]);
  const { catalog, loading: loadingCatalog, loadCatalog } = useQuickStartCatalog(onCatalogError);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>(userId ? 'loading' : 'ready');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [goal, setGoal] = useState('');
  const [startDate, setStartDate] = useState(todayISO);
  const [globalNote, setGlobalNote] = useState('');
  const [days, setDays] = useState<LocalDay[]>(() => [createDefaultDay(0)]);
  const [globalVars, setGlobalVars] = useState<GlobalVariable[]>(() => createPlanVariables('athlete'));
  const [varDefinitions, setVarDefinitions] = useState<Record<string, string>>(() => ({ ...PLAN_VARIABLE_DEFINITIONS }));
  const [weekdayMapping, setWeekdayMapping] = useState(REST_WEEK);
  const [metaOpen, setMetaOpen] = useState(true);
  const [saving, setSaving] = useState(false);
  const [is1RMModalOpen, setIs1RMModalOpen] = useState<boolean | null>(null);
  const [calcTargetEx, setCalcTargetEx] = useState<LoadTarget | null>(null);

  useEffect(() => () => {
    clearTimeout(toastTimer.current);
    clearTimeout(navigationTimer.current);
  }, []);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    async function load(id: string) {
      try {
        const plan = await readActiveQuickStartPlan(id);
        if (!active) return;
        if (plan) {
          const planDays = plan.trainingDays?.length ? convertTrainingDaysToLocalDays(plan.trainingDays) : [createDefaultDay(0)];
          setGoal(plan.portada?.userGoal || '');
          setStartDate(plan.portada?.startDate || todayISO());
          setGlobalNote(plan.portada?.globalNote || '');
          setGlobalVars(plan.globalVariables ?? createPlanVariables('athlete'));
          setVarDefinitions(plan.variableDefinitions ?? { ...PLAN_VARIABLE_DEFINITIONS });
          setDays(planDays);
          setWeekdayMapping(fitWeekdayMapping(plan.weekdayMapping, planDays.length));
        }
        setLoadState('ready');
      } catch (error) {
        if (!active) return;
        console.warn('No se pudo cargar el plan del servidor:', error);
        setLoadState('error');
      }
    }
    void load(userId);
    return () => { active = false; };
  }, [userId, loadAttempt]);

  const handleWeekdayMap = (dayOfWeek: string, trainingDayIdx: number) => {
    setWeekdayMapping(prev => ({ ...prev, [dayOfWeek]: trainingDayIdx }));
  };

  const applyDays = (nextDays: LocalDay[]) => {
    setDays(nextDays);
    setWeekdayMapping(previous => fitWeekdayMapping(previous, nextDays.length));
  };

  const removeDayFromSchedule = (index: number) => {
    setWeekdayMapping(previous => Object.fromEntries(Object.entries(previous).map(([day, slot]) =>
      [day, slot === index ? -1 : slot > index ? slot - 1 : slot],
    )));
  };

  const removeVariableFromExercises = (variable: GlobalVariable) => {
    const keys = new Set([variableKey(variable), canonicalPlanVariableKey(variable.label)]);
    setDays(previous => previous.map(day => ({
      ...day,
      exercises: day.exercises.map(exercise => ({
        ...exercise,
        variables: Object.fromEntries(Object.entries(exercise.variables || {}).filter(([key]) =>
          !keys.has(canonicalPlanVariableKey(key)),
        )),
      })),
    })));
  };

  const openCalculator = (target: LoadTarget | null = null) => {
    setCalcTargetEx(target);
    setIs1RMModalOpen(true);
  };

  const closeCalculator = () => {
    setCalcTargetEx(null);
    setIs1RMModalOpen(false);
  };

  const applyCalculatedLoad = (weight: number, unit: 'kg' | 'lbs', reps: number) => {
    if (!calcTargetEx) return;
    const { dayId, exId, varKey } = calcTargetEx;
    const targetUnit = varKey === 'peso' ? 'kg' : unit;
    const targetWeight = (unit === targetUnit ? weight : weight * 0.45359237).toFixed(1);
    const repsVar = globalVars.find(variable => variableKey(variable) === 'repeticiones'
      || /repetici|reps|^rep$|^repetitions$/.test(variable.label.toLowerCase().trim()));
    const updates: Record<string, string> = { [varKey]: targetWeight };
    if (repsVar) updates[variableKey(repsVar)] = String(reps);
    setDays(prev => updatePlanExercise(prev, dayId, exId, exercise => ({
      ...exercise,
      variables: { ...exercise.variables, ...updates },
    })));
    showToast(`✅ Carga de ${targetWeight} ${targetUnit}${repsVar ? ` y ${reps} repeticiones` : ''} aplicada`);
  };

  const handleSave = async () => {
    if (saving) return;
    if (!userId) {
      showToast('Debes iniciar sesión para guardar', 'error');
      return;
    }
    if (!days.some(day => day.exercises.some(exercise => exercise.nombre.trim()))) {
      showToast('Agrega al menos un ejercicio con nombre', 'error');
      return;
    }

    setSaving(true);
    try {
      await saveQuickStartPlan(userId, {
        portada: { userName: name, userGoal: goal, startDate, planVigenciaPlan: String(validDays), trainerName: name, globalNote },
        globalVariables: globalVars,
        variableDefinitions: varDefinitions,
        days,
        weekdayMapping,
      }, indexCatalog(await loadCatalog()));
      showToast('✅ Plan guardado con éxito');
      navigationTimer.current = setTimeout(() => navigate('/dashboard'), 1200);
    } catch (error) {
      console.error('Error al guardar plan:', error);
      const message = (error as { message?: string } | null)?.message;
      showToast(message || 'Error al guardar el plan', 'error');
      setSaving(false);
    }
  };

  return (
    <div className="quick-start" style={styles.page}>
      <AthleteNavbar />

      <div className="container stagger-3" style={styles.container}>
        {/* Header */}
        <div style={styles.headerWrap}>
          <button
            style={styles.backBtn}
            onClick={() => navigate('/dashboard')}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'rgba(255,255,255,0.08)';
              e.currentTarget.style.color = 'white';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'rgba(255,255,255,0.04)';
              e.currentTarget.style.color = '#a4b0a8';
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="15 18 9 12 15 6" />
            </svg>
            Volver al Dashboard
          </button>

          <h1 style={styles.title}>QUICK START — MI PLAN PERSONAL</h1>
          <p style={styles.subtitle}>Diseña tu propia rutina de entrenamiento</p>
        </div>

        {loadState === 'loading' && <p role="status" style={styles.card}>Cargando tu plan…</p>}
        {loadState === 'error' && (
          <div role="alert" style={styles.card}>
            <p>No pudimos abrir tu plan. Comprueba la conexión y vuelve a intentarlo.</p>
            <button type="button" style={styles.addExBtn} onClick={() => {
              setLoadState('loading');
              setLoadAttempt(attempt => attempt + 1);
            }}>Reintentar</button>
          </div>
        )}
        {loadState === 'ready' && (
          <>
            {/* ── Step 1: Plan Metadata ──────────────────────────────────────────── */}
            <div style={styles.card}>
              <button
                type="button"
                style={{ ...styles.collapsibleHeader, width: '100%', background: 'none', border: 'none', padding: 0, font: 'inherit', color: 'inherit', textAlign: 'left' }}
                onClick={() => setMetaOpen(!metaOpen)}
                aria-expanded={metaOpen}
              >
                <div style={styles.sectionLabel}>
                  <span style={styles.stepBadge}>1</span>
                  Datos del Plan
                </div>
                <svg
                  width="16" height="16" viewBox="0 0 24 24" fill="none"
                  stroke="var(--theme-primary)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
                  style={{
                    transform: metaOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                    transition: 'transform 0.3s ease',
                  }}
                >
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>

              {metaOpen && (
                <div style={{ marginTop: '14px' }}>
                  {/* Goal */}
                  <div style={{ marginBottom: '14px' }}>
                    <label style={styles.label}>Mi Objetivo</label>
                    <input
                      type="text"
                      placeholder="Ej: Ganar masa muscular, definición, fuerza..."
                      value={goal}
                      onChange={(e) => setGoal(e.target.value)}
                      style={styles.input}
                      onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--theme-primary)'; }}
                      onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--theme-border)'; }}
                    />
                  </div>

                  {/* Start Date */}
                  <div style={{ marginBottom: '14px' }}>
                    <label style={styles.label}>Fecha de Inicio</label>
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      style={{ ...styles.input, colorScheme: 'dark' }}
                      onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--theme-primary)'; }}
                      onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--theme-border)'; }}
                    />
                  </div>

                  {/* Global Note */}
                  <div>
                    <label style={styles.label}>Nota General (Opcional)</label>
                    <textarea
                      placeholder="Agrega notas generales para tu plan..."
                      value={globalNote}
                      onChange={(e) => setGlobalNote(e.target.value)}
                      style={styles.textarea}
                      onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--theme-primary)'; }}
                      onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--theme-border)'; }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* ── Step 1.5: Weekday Config ───────────────────────────────────────── */}
            <div style={styles.card}>
              <div style={styles.sectionLabel}>
                <span style={styles.stepBadge}>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" style={{ verticalAlign: '-1px' }}><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                </span>
                Configuración de Días de la Semana
              </div>
              <p className="desc-text" style={{ margin: '0 0 16px 0', fontSize: '12px', color: '#a4b0a8', lineHeight: '1.4' }}>
                Asigna qué día de tu rutina le corresponde a cada día calendario de la semana para activar el banner dinámico en tu Dashboard.
              </p>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(80px, 1fr))', gap: '8px' }}>
                {['Dom', 'Lun', 'Mar', 'Mie', 'Jue', 'Vie', 'Sab'].map((dayName, idx) => {
                  const currentVal = weekdayMapping[String(idx)] ?? -1;
                  return (
                    <div
                      key={idx}
                      style={{
                        textAlign: 'center',
                        background: 'var(--theme-badge-bg)',
                        padding: '10px 8px',
                        border: '1px solid var(--theme-border)',
                        borderRadius: '10px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        gap: '6px',
                      }}
                    >
                      <div style={{
                        fontSize: '12px',
                        fontWeight: 700,
                        textTransform: 'none',
                        letterSpacing: '0',
                        color: '#ff7e2e',
                        fontFamily: "'Inter', sans-serif"
                      }}>
                        {dayName}
                      </div>
                      <select
                        aria-label={dayName}
                        value={currentVal}
                        onChange={(e) => handleWeekdayMap(String(idx), parseInt(e.target.value, 10))}
                        style={{
                          background: '#1a211e',
                          border: '1px solid rgba(255, 255, 255, 0.08)',
                          color: 'white',
                          fontSize: '12px',
                          padding: '4px',
                          width: '100%',
                          borderRadius: '6px',
                          cursor: 'pointer',
                          height: '28px',
                          boxSizing: 'border-box',
                        }}
                      >
                        <option value={-1} style={{ background: '#121716', color: 'white' }}>Descanso</option>
                        {days.map((day, dIdx) => (
                          <option key={day.id} value={dIdx} style={{ background: '#121716', color: 'white' }}>
                            {day.name || `Día ${dIdx + 1}`}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* ── Step 2: Training Days ──────────────────────────────────────────── */}
            <div style={styles.card}>
              <div style={styles.sectionLabel}>
                <span style={styles.stepBadge}>2</span>
                Días de Entrenamiento
                <span style={{ fontSize: '12px', color: '#a4b0a8', fontWeight: 500, fontFamily: 'inherit', marginLeft: 'auto' }}>
                  {days.length}/7 días
                </span>
              </div>

                <QuickStartTemplates athleteId={userId || 'default'} days={days} onApplyDays={applyDays} showToast={showToast} />
                <QuickStartDaysEditor
                  days={days} setDays={setDays} globalVars={globalVars}
                  catalog={catalog} loadingCatalog={loadingCatalog} loadCatalog={loadCatalog}
                  onRemoveDay={removeDayFromSchedule} onCalculate={openCalculator} showToast={showToast}
                />
              </div>
              <QuickStartVariables
                globalVars={globalVars} setGlobalVars={setGlobalVars}
                varDefinitions={varDefinitions} setVarDefinitions={setVarDefinitions}
                onRemoveVariable={removeVariableFromExercises} showToast={showToast}
              />
            {/* ── Save Button ────────────────────────────────────────────────────── */}
            <button
              style={{
                ...styles.saveBtn,
                opacity: saving ? 0.6 : 1,
                pointerEvents: saving ? 'none' : 'auto',
              }}
              onClick={handleSave}
              disabled={saving}
              onMouseEnter={(e) => {
                if (!saving) e.currentTarget.style.transform = 'translateY(-2px)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'translateY(0)';
              }}
            >
              {saving ? (
                <>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ animation: 'quick-start-spin 1s linear infinite' }}>
                    <path d="M21 12a9 9 0 1 1-6.219-8.56" />
                  </svg>
                  Guardando...
                </>
              ) : (
                <>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11z" />
                    <polyline points="17 21 17 13 7 13 7 21" />
                    <polyline points="7 3 7 8 15 8" />
                  </svg>
                  Guardar Mi Plan
                </>
              )}
            </button>

            {/* Summary line */}
            <p style={{
              textAlign: 'center',
              fontSize: '12px',
              color: 'rgba(255,255,255,0.25)',
              marginTop: '14px',
            }}>
              {days.length} {days.length === 1 ? 'día' : 'días'} · {days.reduce((acc, d) => acc + d.exercises.filter((e) => e.nombre.trim()).length, 0)} ejercicios configurados
            </p>
          </>
        )}
      </div>

      {/* Floating Action Button (FAB) for 1RM calculator */}
      <button
        id="fab1RMBtn"
        onClick={() => openCalculator()}
        style={{
          position: 'fixed',
          bottom: '24px',
          right: '24px',
          background: 'var(--theme-btn-gradient)',
          border: 'none',
          borderRadius: '50%',
          width: '48px',
          height: '48px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'white',
          cursor: 'pointer',
          boxShadow: 'none',
          zIndex: 1000,
          transition: 'all 0.2s'
        }}
        title="Calculadora 1RM"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4" y="2" width="16" height="20" rx="2" ry="2" />
          <line x1="9" y1="22" x2="9" y2="16" />
          <line x1="15" y1="22" x2="15" y2="16" />
          <line x1="9" y1="16" x2="15" y2="16" />
          <line x1="9" y1="12" x2="15" y2="12" />
          <line x1="9" y1="8" x2="15" y2="8" />
          <line x1="12" y1="8" x2="12" y2="12" />
        </svg>
      </button>

      {is1RMModalOpen !== null && (
        <ErrorBoundary label="Calculadora 1RM">
          <Suspense fallback={null}>
            <RMCalculatorModal
              isOpen={is1RMModalOpen}
              onClose={closeCalculator}
              showToast={showToast}
              appearance="athlete"
              onApplyLoad={calcTargetEx ? applyCalculatedLoad : undefined}
            />
          </Suspense>
        </ErrorBoundary>
      )}
      <Toast message={toastState.message} type={toastState.type} visible={toastState.visible} />
    </div>
  );
}

export default QuickStartPlanner;
