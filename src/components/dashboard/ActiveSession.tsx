import { persistPlanSnapshot } from '../../lib/planCache';
import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabaseClient';
import { PlanData, ExpressBlockAudit, type Exercise } from '../../types/database.types';
import { activateSessionCache, writeSessionsToCache, readSessionsFromCache, syncOfflineSessions } from '../../lib/sessions';
import { autoRegulatePlanForNextWeek } from '../../lib/periodizationEngine';
import { ErrorBoundary } from '../common/ErrorBoundary';
import { SessionSeriesRow } from './SessionSeriesRow';
import { WorkoutRestTimer } from './WorkoutRestTimer';
import { playRestTimerStartAlert } from '../../lib/workoutRestAlerts';
import { useModalA11y } from '../../hooks/useModalA11y';
import { useWakeLock } from '../../hooks/useWakeLock';
import { isFunctionalExercise, lbsToKg, kgToLbs } from '../../lib/exerciseUtils';
import { computeBlockTags, applyExpressMode, computeNextExerciseStep, getPendingBlockSets, chainExercisesWithReorder, swapBlockPartner } from '../../lib/exerciseBlockUtils';
import { ExerciseBlockSequence } from '../common/ExerciseBlockSequence';
import { WorkoutSupersetDialog, type WorkoutBlockDraft } from './WorkoutSupersetDialog';
import { buildWorkoutExercises, getWorkoutProgress, isExerciseFinished } from '../../lib/workoutProgress';
import { readWorkoutDraft } from '../../lib/workoutDraft';
import { useWorkoutDraftPersistence } from '../../hooks/useWorkoutDraftPersistence';
import type { ActiveExercise, WorkoutRest } from '../../lib/workoutDraft';

function toBlockExercises(exercises: ActiveExercise[]): Exercise[] {
  return exercises.map(({ id, nombre, block_id, block_rest, transition_rest }) => ({
    id, nombre, block_id, block_rest, transition_rest, variables: {},
  }));
}

function applyWorkoutBlocks(exercises: ActiveExercise[], blocks: Exercise[]): ActiveExercise[] {
  const original = new Map(exercises.map(exercise => [exercise.id, exercise]));
  const tags = computeBlockTags(blocks);
  return blocks.map(({ id, block_id, block_rest, transition_rest }) => ({
    ...original.get(id)!, block_id, block_rest, transition_rest, block_tag: tags[id],
  }));
}

/**
 * ActiveSession — Ultra-minimalist workout logging screen.
 *
 * Design principle: max 5 taps per set.
 *   Open → see exercise → tap peso → tap reps → tap ✓ → next
 *
 * This component is a standalone full-screen route (/session/active/:dayIndex)
 * without the athlete navbar, so there are zero distractions during the workout.
 */
const ActiveSession: React.FC<{ ownerId: string; dayIndex: number; offlineOnly?: boolean }> = ({ ownerId, dayIndex, offlineOnly = false }) => {
  const navigate = useNavigate();
  const [initialDraft] = useState(() => readWorkoutDraft(ownerId));

  // Prevent screen suspension during the active workout session
  useWakeLock(true);

  // ─── Plan data ───────────────────────────────────────────────────────────
  const [plan, setPlan] = useState<PlanData | null>(null);
  const [exercises, setExercises] = useState<ActiveExercise[]>(initialDraft?.exercises ?? []);
  const [currentIdx, setCurrentIdx] = useState(initialDraft?.currentIdx ?? 0);
  const exerciseHeadingRef = useRef<HTMLHeadingElement>(null);
  const revealExerciseRef = useRef(false);
  useEffect(() => {
    if (!revealExerciseRef.current) return;
    revealExerciseRef.current = false;
    exerciseHeadingRef.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [currentIdx, exercises]);
  const [activeMediaType, setActiveMediaType] = useState<'image' | 'gif'>('image');
  const [saving, setSaving] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const closeExitDialog = () => { setConfirmDiscard(false); setShowExitConfirm(false); };
  const exitDialogRef = useModalA11y<HTMLDivElement>({ isOpen: showExitConfirm, onClose: closeExitDialog });
  const [sessionNotes, setSessionNotes] = useState(initialDraft?.notes ?? '');
  const [showFullImage, setShowFullImage] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const fullImageDialogRef = useModalA11y<HTMLDivElement>({
    isOpen: showFullImage,
    onClose: () => setShowFullImage(false),
  });
  const guideDialogRef = useModalA11y<HTMLDivElement>({
    isOpen: showGuideModal,
    onClose: () => setShowGuideModal(false),
  });
  const [showFeedbackGuide, setShowFeedbackGuide] = useState(false);
  const [showExpressModal, setShowExpressModal] = useState(false);
  const expressBlocksAudit = useMemo<ExpressBlockAudit[]>(() => {
    const namesByBlock = new Map<string, string[]>();
    for (const exercise of exercises) {
      if (!exercise.block_id || !exercise.block_tag) continue;
      const names = namesByBlock.get(exercise.block_id) ?? [];
      names.push(exercise.nombre);
      namesByBlock.set(exercise.block_id, names);
    }
    return Array.from(namesByBlock, ([block_id, exercise_names]) => ({
      block_id, exercise_names,
    }));
  }, [exercises]);
  const expressModeActive = expressBlocksAudit.length > 0;

  // Unidad de entrada de peso seleccionada por el atleta ('kg' | 'lbs')
  const [weightUnit, setWeightUnit] = useState<'kg' | 'lbs'>(() => {
    try {
      return initialDraft?.weightUnit ?? (localStorage.getItem('active_session_weight_unit') === 'lbs' ? 'lbs' : 'kg');
    } catch {
      return 'kg';
    }
  });

  const handleToggleWeightUnit = (unit: 'kg' | 'lbs') => {
    if (unit === weightUnit) return;
    // Los pesos ya escritos están en la unidad anterior. Al guardar todo se
    // convierte con la unidad activa, así que hay que pasarlos a la nueva
    // unidad aquí; si no, 100 kg escritos se guardarían como 100 lbs (45 kg).
    const convert = unit === 'lbs' ? kgToLbs : lbsToKg;
    setExercises(prev => prev.map(ex => ({
      ...ex,
      series: ex.series.map(s => {
        const raw = String(s.peso ?? '').trim();
        return /^\d+([.,]\d+)?$/.test(raw) && parseFloat(raw.replace(',', '.')) > 0
          ? { ...s, peso: String(convert(raw.replace(',', '.'))) }
          : s;
      }),
    })));
    setWeightUnit(unit);
    try {
      localStorage.setItem('active_session_weight_unit', unit);
    } catch {}
  };

  // Ejercicios de un bloque cuyo `currentIdx` ya avanzó (round-robin) pero que
  // acaban de terminar TODAS sus series — sin esto, su panel de feedback
  // (RIR/Estímulo/Recuperación) nunca alcanza a mostrarse, porque el puntero
  // ya se movió al compañero antes del siguiente render.
  const [pendingFeedbackIds, setPendingFeedbackIds] = useState<string[]>(initialDraft?.pendingFeedbackIds ?? []);

  // ─── Rest timer ──────────────────────────────────────────────────────────
  const [rest, setRest] = useState<WorkoutRest | null>(() =>
    initialDraft?.rest && initialDraft.rest.endsAt > Date.now() ? initialDraft.rest : null);
  /** Marca de tiempo (ms) de cuándo arrancó el descanso más reciente, por
   * índice de ejercicio — para medir cuánto descansó realmente el atleta
   * entre series (no lo prescrito). Ver ActiveExercise.descansosReales. */
  const { draftError, restStartedAt: restStartedAtRef, beginSave, isCurrent, clearAfterSave, endSave, discard } =
    useWorkoutDraftPersistence(ownerId, dayIndex, initialDraft, {
      currentIdx, exercises, weightUnit, notes: sessionNotes, pendingFeedbackIds, rest,
    });

  // ─── Load plan from localStorage & Supabase fallback ─────────────────────
  useEffect(() => {
    let isMounted = true;

    const loadPlan = async () => {
      try {
        let parsed: PlanData | null = null;
        const raw = localStorage.getItem('pwa_client_plan');
        if (raw) {
          try {
            parsed = JSON.parse(raw);
          } catch (e) {
            console.error('Error parsing pwa_client_plan from localStorage:', e);
          }
        }

        const idx = dayIndex;

        if (initialDraft) {
          setPlan(parsed);
          return;
        }

        // Fallback a Supabase si no hay plan en caché local o si no existe el día
        if ((!parsed || !parsed.trainingDays?.[idx]) && navigator.onLine) {
          try {
            const { data: { session } } = await supabase.auth.getSession();
            if (session?.user.id === ownerId) {
              const { data: plansList } = await supabase
                .from('planes')
                .select('*')
                .eq('cliente_id', session.user.id)
                .eq('activo', true)
                .order('created_at', { ascending: false })
                .limit(1);

              if (plansList && plansList.length > 0 && plansList[0].datos_plan) {
                parsed = plansList[0].datos_plan as PlanData;
                if (isMounted) persistPlanSnapshot(parsed, ownerId);
              }
            }
          } catch (err) {
            console.warn('ActiveSession: no se pudo sincronizar plan de Supabase:', err);
          }
        }

        if (!isMounted || !parsed) return;
        setPlan(parsed);

        const day = parsed.trainingDays?.[idx];
        if (!day || !day.exercises) return;

        setExercises(buildWorkoutExercises(day, idx, weightUnit));
      } catch (e) {
        console.error('Error loading plan for ActiveSession:', e);
      }
    };

    loadPlan();

    return () => {
      isMounted = false;
    };
  // The initial load must not rebuild weights when the athlete changes units.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayIndex, ownerId, initialDraft]);

  // Set initial active media type based on what is available when selected exercise changes
  useEffect(() => {
    const curEx = exercises[currentIdx];
    if (curEx) {
      setActiveMediaType(curEx.image_url ? 'image' : 'gif');
    }
  }, [currentIdx, exercises]);

  // Cargar dinámicamente el gif_url del catálogo global si no viene en el plan
  useEffect(() => {
    let isMounted = true;
    const fetchGlobalGif = async () => {
      const curEx = exercises[currentIdx];
      if (curEx && !curEx.gif_url && navigator.onLine) {
        try {
          const { data } = await supabase
            .from('ejercicios_globales')
            .select('gif_url')
            .ilike('nombre', curEx.nombre.trim())
            .maybeSingle();

          if (isMounted && data?.gif_url) {
            setExercises(prev => prev.map(ex =>
              ex.id === curEx.id ? { ...ex, gif_url: data.gif_url } : ex
            ));
          }
        } catch (e) {
          console.warn('Error fetching global gif_url:', e);
        }
      }
    };
    fetchGlobalGif();
    return () => { isMounted = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentIdx]);

  const startRestTimer = useCallback((seconds: number, type: WorkoutRest['type']) => {
    setRest(seconds > 0 ? { type, seconds, endsAt: Date.now() + seconds * 1000 } : null);
    playRestTimerStartAlert(type);
  }, []);
  const clearRest = useCallback(() => setRest(null), []);

  // ─── Series handlers ──────────────────────────────────────────────────────
  const handleSeriesFieldChange = useCallback(
    (exIdx: number, sIdx: number, field: 'reps' | 'peso', value: string) => {
      setExercises(prev => {
        const copy = [...prev];
        const series = [...copy[exIdx].series];
        if (field === 'reps') {
          if (value === '') {
            series[sIdx] = { ...series[sIdx], reps: '' };
          } else {
            const parsed = parseInt(value, 10);
            series[sIdx] = { ...series[sIdx], reps: isNaN(parsed) ? '' : parsed };
          }
        } else {
          series[sIdx] = { ...series[sIdx], peso: value };
        }
        copy[exIdx] = { ...copy[exIdx], series };
        return copy;
      });
    },
    []
  );

  const handleSeriesDone = useCallback(
    (exIdx: number, sIdx: number) => {
      const exercise = exercises[exIdx];
      const set = exercise?.series[sIdx];
      if (!set) return;
      const isCurrentlyDone = set.done;

      setExercises(prev => {
        const copy = [...prev];
        const series = [...copy[exIdx].series];

        if (isCurrentlyDone) {
          series[sIdx] = { ...series[sIdx], done: false };
        } else {
          // Fill in ghost values if the field is still empty
          if (!series[sIdx].peso && copy[exIdx].suggestedPeso) {
            const defaultWeight = weightUnit === 'lbs'
              ? String(kgToLbs(copy[exIdx].suggestedPeso))
              : copy[exIdx].suggestedPeso;
            series[sIdx] = { ...series[sIdx], peso: defaultWeight };
          }
          if (!series[sIdx].reps && copy[exIdx].suggestedReps) {
            series[sIdx] = { ...series[sIdx], reps: copy[exIdx].suggestedReps };
          }
          series[sIdx] = { ...series[sIdx], done: true };
        }

        copy[exIdx] = { ...copy[exIdx], series };
        return copy;
      });

      if (isCurrentlyDone) {
        // Se deshizo una serie que ya estaba marcada: si ese ejercicio tenía
        // un feedback pendiente flotante (por haber terminado dentro de una
        // Súper Serie), ya no aplica — vuelve a tener series sin completar.
        setPendingFeedbackIds(prev => prev.filter(id => id !== exercise.id));
      }

      // Start rest timer only if marked as done (was not done previously)
      if (!isCurrentlyDone) {
        // Guardar descanso real medido
        const startedAt = restStartedAtRef.current[exercise.id];
        if (startedAt) {
          const elapsedSeconds = Math.round((Date.now() - startedAt) / 1000);
          if (elapsedSeconds > 0) {
            setExercises(prev => {
              const copy = [...prev];
              const descansosReales = [...(copy[exIdx].descansosReales || []), elapsedSeconds];
              copy[exIdx] = { ...copy[exIdx], descansosReales };
              return copy;
            });
          }
        }
        restStartedAtRef.current[exercise.id] = Date.now();

        // Calculate next step in round-robin or standard progression
        const updatedExercisesState = exercises.map((e, idx) => {
          if (idx !== exIdx) return e;
          const seriesCopy = [...e.series];
          seriesCopy[sIdx] = { ...seriesCopy[sIdx], done: true };
          return { ...e, series: seriesCopy };
        });

        const step = computeNextExerciseStep(updatedExercisesState, exIdx, sIdx);
        startRestTimer(step.timerSeconds, step.timerType);

        // Si este ejercicio (dentro de una Súper Serie) acaba de terminar
        // TODAS sus series y el motor ya se va a mover a otro (compañero o
        // el siguiente del día), su feedback quedaría inalcanzable — se
        // guarda como pendiente para mostrarlo aparte, sin bloquear el avance.
        const finishedAllSeries = updatedExercisesState[exIdx].series.every(s => s.done);
        if (finishedAllSeries && updatedExercisesState[exIdx].block_id && step.nextIdx !== exIdx) {
          setPendingFeedbackIds(prev => prev.includes(exercise.id) ? prev : [...prev, exercise.id]);
        }

        if (step.nextIdx !== currentIdx) {
          revealExerciseRef.current = true;
          setCurrentIdx(step.nextIdx);
        }
      }
    },
    [exercises, currentIdx, startRestTimer, weightUnit, restStartedAtRef]
  );

  const handleFeedbackChange = useCallback(
    (exIdx: number, field: 'feedback_estimulo' | 'feedback_recuperacion', value: string) => {
      setExercises(prev => {
        const copy = [...prev];
        copy[exIdx] = { ...copy[exIdx], [field]: value };
        return copy;
      });
    },
    []
  );

  const handleApplyExpressMode = (mode: 'supersets' | 'circuit' | 'reset') => {
    const result = applyExpressMode(toBlockExercises(exercises), mode);
    setExercises(applyWorkoutBlocks(exercises, result.exercises));
  };

  const handleChainSelectedExercises = (draft: WorkoutBlockDraft): boolean => {
    const current = exercises[currentIdx];
    if (!current) return false;
    const ids = exercises.filter(exercise => draft.ids.includes(exercise.id)
      && (!isExerciseFinished(exercise) || Boolean(draft.blockId && exercise.block_id === draft.blockId)))
      .map(exercise => exercise.id);
    const result = chainExercisesWithReorder(
      toBlockExercises(exercises), '', ids, draft.roundRest, draft.transitionRest, draft.blockId,
    );
    if (!result.chainedBlockId) return false;

    const updated = applyWorkoutBlocks(exercises, result.exercises);
    const currentIndex = updated.findIndex(exercise => exercise.id === current.id);
    const pending = ids.includes(current.id) ? getPendingBlockSets(updated, result.chainedBlockId)[0] : undefined;
    setExercises(updated);
    setCurrentIdx(pending?.exerciseIndex ?? currentIndex);
    return true;
  };

  const handleSwapPartnerInActiveSession = (oldPartnerId: string, newPartnerId: string) => {
    const current = exercises[currentIdx];
    if (!current) return;
    const result = swapBlockPartner(toBlockExercises(exercises), current.id, oldPartnerId, newPartnerId);
    const updated = applyWorkoutBlocks(exercises, result);
    setExercises(updated);
    setCurrentIdx(updated.findIndex(exercise => exercise.id === current.id));
  };

  const handleUngroupBlock = (blockId: string) => {
    const result = toBlockExercises(exercises).map(exercise => exercise.block_id === blockId
      ? { ...exercise, block_id: undefined, block_rest: undefined, transition_rest: undefined } : exercise);
    setExercises(applyWorkoutBlocks(exercises, result));
  };

  // ─── Navigation ───────────────────────────────────────────────────────────
  const {
    currentExercise, currentBlock, allSeriesDone, nextSetIndex, blockComplete,
    nextExerciseIndex, nextBlockExercise,
  } = useMemo(() => getWorkoutProgress(exercises, currentIdx), [exercises, currentIdx]);
  const totalExercises = exercises.length;
  const isFirst = currentIdx === 0;
  const isLast = nextExerciseIndex < 0;

  const handleNext = useCallback(() => {
    if (nextExerciseIndex >= 0) {
      revealExerciseRef.current = true;
      setCurrentIdx(nextExerciseIndex);
      // Cancel rest timer on manual nav
      setRest(null);
    }
  }, [nextExerciseIndex]);

  const handlePrev = useCallback(() => {
    if (currentIdx > 0) {
      revealExerciseRef.current = true;
      setCurrentIdx(prev => prev - 1);
      setRest(null);
    }
  }, [currentIdx]);

  // ─── Save session ─────────────────────────────────────────────────────────
  const handleSaveSession = useCallback(async () => {
    if (offlineOnly) return;
    const operationId = beginSave();
    if (!operationId) return;
    setSaving(true);

    try {
      const today = new Date();
      const fecha = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

      // Build exercises list for saving (mirrors AddSesion.handleSaveSession structure)
      const ejerciciosGuardar = exercises
        .filter(ex => ex.series.some(s => s.done))
        .map((ex, index) => {
          const isFunc = isFunctionalExercise(ex);
          const repsArray = ex.series
            .filter(s => s.done)
            .map(s => {
              const r = parseInt(String(s.reps), 10);
              return isNaN(r) || r < 1 ? ex.suggestedReps || 1 : r;
            });
          const pesoRaw = (ex.series.find(s => s.done)?.peso || '').trim().toLowerCase().replace(',', '.');
          let pesoNum: number | null = null;
          if (!isFunc) {
            if (pesoRaw === '' || pesoRaw === 'autocarga') {
              pesoNum = 0;
            } else {
              const parsed = parseFloat(pesoRaw) || 0;
              // Si el atleta ingresó en LBS, convertimos transparentemente a KG
              // para garantizar prevalencia canónica en Kilos en la base de datos y periodización
              pesoNum = weightUnit === 'lbs' ? lbsToKg(parsed) : parsed;
            }
          }
          const descansoReal = ex.descansosReales?.length
            ? Math.round(ex.descansosReales.reduce((a, b) => a + b, 0) / ex.descansosReales.length)
            : undefined;
          return {
            id_ej: 1000 + index,
            nombre: ex.nombre.trim().charAt(0).toUpperCase() + ex.nombre.trim().slice(1),
            grupo: ex.grupo,
            peso: pesoNum,
            repsArray,
            rpe: isFunc ? null : (ex.rirPercibido ?? (parseFloat(ex.targetRIR) || 2)),
            descanso: ex.descanso,
            descansoReal,
            fecha,
            notas_ej: '',
            feedback_estimulo: ex.feedback_estimulo,
            feedback_recuperacion: ex.feedback_recuperacion,
          };
        });

      // ── Offline-first: save to local cache ──
      await activateSessionCache(ownerId);
      if (!isCurrent()) return;
      const sesiones = readSessionsFromCache(ownerId);
      const nextSesionId = sesiones.length > 0
        ? Math.max(...sesiones.map((s: any) => (typeof s.id === 'number' ? s.id : 0))) + 1
        : 1;

      const finalNotes = expressModeActive
        ? (sessionNotes ? `${sessionNotes}\n[⚡ Súper Serie]` : '[⚡ Súper Serie]')
        : sessionNotes;

      const nuevaSesion = {
        id: nextSesionId,
        operation_id: operationId,
        fecha,
        notas_sesion: finalNotes,
        ejercicios: ejerciciosGuardar,
        express_mode: expressModeActive || undefined,
        express_blocks: expressBlocksAudit.length > 0 ? expressBlocksAudit : undefined,
      };
      const savedSession = sesiones.find(session => session.operation_id === nuevaSesion.operation_id);
      if (!savedSession) sesiones.push(nuevaSesion);
      if (!await writeSessionsToCache(sesiones, ownerId)) {
        throw new Error('El almacenamiento del dispositivo no está disponible. Tu borrador se conserva si ya se había guardado.');
      }
      clearAfterSave(operationId);

      await syncOfflineSessions(ownerId);
      const savedOnline = navigator.onLine && !readSessionsFromCache(ownerId).some(s => s.operation_id === nuevaSesion.operation_id && typeof s.id === 'number');


      // ── Auto-regulation ──
      if (!savedSession && plan?.periodizationConfig?.enabled) {
        try {
          const updatedPlan = autoRegulatePlanForNextWeek(
            plan,
            ejerciciosGuardar.map(e => ({
              nombre: e.nombre,
              repsArray: e.repsArray,
              peso: e.peso,
              rir: e.rpe,
              fecha: e.fecha,
              descansoReal: e.descansoReal,
              feedback_estimulo: e.feedback_estimulo,
              feedback_recuperacion: e.feedback_recuperacion,
            }))
          );
          if (updatedPlan) {
            persistPlanSnapshot(updatedPlan, ownerId);
            if (navigator.onLine) {
              const { data: activePlan } = await supabase
                .from('planes')
                .select('id')
                .eq('cliente_id', ownerId)
                .eq('activo', true)
                .maybeSingle();
              if (activePlan) {
                await supabase.from('planes').update({ datos_plan: updatedPlan }).eq('id', activePlan.id);
              }
            }
          }
        } catch (ePeriod) {
          console.error('Error en auto-regulación:', ePeriod);
        }
      }

      // ── Navigate to summary screen ──
      navigate('/session/complete', {
        state: {
          exercises: exercises
            .filter(ex => ex.series.some(s => s.done))
            .map(ex => ({
              nombre:                ex.nombre,
              grupo:                 ex.grupo,
              series:                ex.series
                                       .filter(s => s.done)
                                       .map(s => ({
                                         reps: s.reps,
                                         // Strip robot emoji from ghost values before passing
                                         peso: s.peso.replace(/^🤖\s*/, '').trim(),
                                       })),
              feedback_estimulo:     ex.feedback_estimulo,
              feedback_recuperacion: ex.feedback_recuperacion,
              targetRIR:             ex.targetRIR,
            })),
          fecha,
          savedOnline,

        },
      });
    } catch (err: any) {
      console.error('Error al guardar sesión:', err);
      alert('Error al guardar: ' + err.message);
    } finally {
      endSave();
      setSaving(false);
    }
  }, [plan, exercises, sessionNotes, expressModeActive, expressBlocksAudit, navigate, weightUnit, ownerId,
    offlineOnly, beginSave, isCurrent, clearAfterSave, endSave]);

  const leaveWorkout = () => {
    navigate(offlineOnly ? '/' : '/dashboard', { replace: true });
  };

  const discardDraft = () => {
    if (!discard()) {
      closeExitDialog();
      return;
    }
    navigate(offlineOnly ? '/login' : '/dashboard', { replace: true });
  };

  if (initialDraft && initialDraft.dayIndex !== dayIndex) {
    return <Navigate to={`/session/active/${initialDraft.dayIndex}`} replace />;
  }

  // ─── Guard: no plan or exercises ──────────────────────────────────────────
  if (!currentExercise) {
    return (
      <div style={{
        minHeight: '100vh', background: '#121716', display: 'flex',
        alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: '16px'
      }}>
        <div style={{ fontSize: '32px' }}>🏋️</div>
        <p style={{ color: '#a4b0a8', fontSize: '14px' }}>Cargando sesión...</p>
        <button
          onClick={() => navigate('/dashboard')}
          style={{
            background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.12)',
            borderRadius: '10px', color: '#a4b0a8', padding: '10px 20px',
            fontSize: '12px', cursor: 'pointer'
          }}
        >
          ← Volver al Dashboard
        </button>
      </div>
    );
  }

  return (
    <div className="active-session-root">
      {draftError && <p className="workout-draft-warning" role="alert">
        {draftError === 'changed'
          ? 'Este entrenamiento cambió en otra pestaña. Vuelve a abrirlo para continuar desde el último borrador.'
          : 'No se pudieron guardar los últimos cambios en este dispositivo. Mantén esta pantalla abierta.'}
      </p>}
      {/* ── Exit Confirm Overlay ── */}
      {showExitConfirm && (
        <div className="active-session-overlay">
          <div className="active-session-exit-card" ref={exitDialogRef} role="dialog" aria-modal="true" aria-labelledby="active-exit-title" tabIndex={-1}>
            <div style={{ fontSize: '28px', marginBottom: '8px' }}>⚠️</div>
            <h3 id="active-exit-title" style={{ margin: '0 0 8px', fontSize: '16px', color: 'white' }}>
              {confirmDiscard ? '¿Descartar el entrenamiento?' : '¿Salir de la sesión?'}
            </h3>
            <p style={{ margin: '0 0 20px', fontSize: '13px', color: '#a4b0a8', lineHeight: 1.5 }}>
              {confirmDiscard ? 'Se perderá el progreso de este entrenamiento.' : draftError
                ? 'Hay cambios que podrían no haberse guardado.' : 'Podrás continuar desde esta serie en este dispositivo.'}
            </p>
            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                className="active-session-btn-secondary"
                onClick={closeExitDialog}
              >
                Continuar
              </button>
              <button
                className="active-session-btn-danger"
                onClick={confirmDiscard ? discardDraft : leaveWorkout}
              >
                {confirmDiscard ? 'Descartar' : 'Salir'}
              </button>
            </div>
            {!confirmDiscard && draftError !== 'changed' && <button
              type="button"
              className="studio-text-button"
              onClick={() => setConfirmDiscard(true)}
            >
              Descartar entrenamiento
            </button>}
          </div>
        </div>
      )}

      {/* ── Top Bar ── */}
      <div className="active-session-topbar">
        <button
          className="active-session-exit-btn"
          onClick={() => setShowExitConfirm(true)}
          aria-label="Salir de la sesión"
        >
          ← Salir
        </button>
        <div className="active-session-progress-text">
          {currentIdx + 1} / {totalExercises} ejercicios
        </div>
        <button
          type="button"
          onClick={() => setShowExpressModal(true)}
          style={{
            background: expressModeActive ? 'rgba(251, 191, 36, 0.2)' : 'rgba(255, 255, 255, 0.06)',
            border: `1px solid ${expressModeActive ? '#f59e0b' : 'rgba(255, 255, 255, 0.15)'}`,
            color: expressModeActive ? '#fbbf24' : 'rgba(255, 255, 255, 0.7)',
            borderRadius: '8px',
            padding: '4px 10px',
            fontSize: '12px',
            fontWeight: 700,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            transition: 'all 0.2s',
          }}
          title="Entrenar en Súper Serie (Agrupar ejercicios para alternar series)"
        >
          <span aria-hidden="true">⚡</span> {currentExercise.block_tag ? 'Súper Serie Activa' : 'Entrenar en Súper Serie'}
        </button>
        {/* Progress bar */}
        <div className="active-session-progress-bar-track">
          <div
            className="active-session-progress-bar-fill"
            style={{ width: `${((currentIdx + 1) / totalExercises) * 100}%` }}
          />
        </div>
      </div>

      {/* ── Contenido del ejercicio actual: si algo rompe acá (datos raros de
           un ejercicio puntual), la topbar y la navegación de abajo siguen
           funcionando — el atleta puede saltar al siguiente ejercicio en
           vez de quedar bloqueado a mitad de un entrenamiento. ── */}
      <ErrorBoundary
        label="Ejercicio actual"
        fallback={(_error, reset) => (
          <div className="active-session-exercise-header" role="alert" style={{ textAlign: 'center', padding: '30px 16px' }}>
            <div style={{ fontSize: '28px', marginBottom: '8px' }}>⚠️</div>
            <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: '13px', marginBottom: '16px' }}>
              No se pudo mostrar este ejercicio. Tu progreso hasta ahora está guardado.
            </p>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
              <button className="active-session-btn-secondary" onClick={reset}>Reintentar</button>
              {currentIdx < totalExercises - 1 && (
                <button className="active-session-nav-btn primary" onClick={() => { reset(); setCurrentIdx(i => i + 1); }}>
                  Saltar al siguiente →
                </button>
              )}
            </div>
          </div>
        )}
      >
      {/* ── Exercise Name ── */}
      <div className="active-session-exercise-header">
        <div style={{ display: 'flex', gap: '6px', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', marginBottom: '6px' }}>
          {currentExercise.isFunctional && (
            <span style={{ fontSize: '12px', color: '#60a5fa', background: 'rgba(59, 130, 246, 0.15)', border: '1px solid rgba(59, 130, 246, 0.35)', padding: '2px 10px', borderRadius: '6px', fontFamily: "'Inter', sans-serif", fontWeight: 800, textTransform: 'none', letterSpacing: '0' }}>
              ⚡ EJERCICIO FUNCIONAL / WOD
            </span>
          )}
          {currentExercise.block_tag && (
            <button
              type="button"
              onClick={() => setShowExpressModal(true)}
              style={{
                fontSize: '12px',
                color: '#f59e0b',
                background: 'rgba(245, 158, 11, 0.15)',
                border: '1px solid rgba(245, 158, 11, 0.4)',
                padding: '2px 10px',
                borderRadius: '6px',
                fontWeight: 800,
                fontFamily: "'Inter', sans-serif",
                letterSpacing: '0',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                cursor: 'pointer'
              }}
              title="Gestionar Bi-serie / Cambiar Compañero"
            >
              ⚡ {currentExercise.block_tag}
            </button>
          )}
        </div>
        <h1 className="active-session-exercise-name" ref={exerciseHeadingRef} tabIndex={-1}>
          {currentExercise.nombre}
        </h1>
        {currentExercise.grupo && (
          <span className="active-session-exercise-group">{currentExercise.grupo}</span>
        )}
        <div className="active-session-exercise-meta">
          {currentExercise.series.length} {currentExercise.isFunctional ? 'rondas / bloques' : 'series'}
          {currentExercise.suggestedReps > 0 && ` · ${currentExercise.suggestedReps} ${currentExercise.isFunctional ? 'trabajo / reps' : 'reps objetivo'}`}
          {currentExercise.targetRIR && ` · ${currentExercise.isFunctional ? 'RPE' : 'RIR'} ${currentExercise.targetRIR}`}
          {currentExercise.block_id && (
            <span style={{ color: '#fbbf24', marginLeft: '6px' }}>
              · Transición: {currentExercise.transition_rest ?? 10}s · Ronda: {currentExercise.block_rest ?? 90}s
            </span>
          )}
        </div>
        <ExerciseBlockSequence
          members={currentBlock.map(exercise => ({
            id: exercise.id, nombre: exercise.nombre, tag: exercise.block_tag,
            progress: `${exercise.series.filter(set => set.done).length}/${exercise.series.length} series`,
          }))}
          currentId={currentExercise.id}
          next={nextBlockExercise?.nombre}
          status={blockComplete ? 'Bloque completado' : 'Bloque activo'}
        />
      </div>

      {/* ── Rest Timer ── */}
      {rest && <WorkoutRestTimer key={rest.endsAt} rest={rest} onDismiss={clearRest} />}

      {/* ── Series Table ── */}
      <div className="active-session-series-container">
        <div className="active-session-series-toolbar">
          <h2>{currentExercise.isFunctional ? 'Tus rondas' : 'Tus series'}</h2>
          {!currentExercise.isFunctional && <div className="active-session-unit-toggle" role="group" aria-label="Unidad de peso">
            <button type="button" onClick={() => handleToggleWeightUnit('kg')} aria-pressed={weightUnit === 'kg'} aria-label="Seleccionar Kilos">KG</button>
            <button type="button" onClick={() => handleToggleWeightUnit('lbs')} aria-pressed={weightUnit === 'lbs'} aria-label="Seleccionar Libras">LBS</button>
          </div>}
        </div>
        <div className="active-session-series-header" aria-hidden="true">
          <span className="active-session-col-label">{currentExercise.isFunctional ? 'Ronda' : 'Serie'}</span>
          <span className="active-session-col-label">{currentExercise.isFunctional ? 'Carga opcional' : 'Peso (' + weightUnit + ')'}</span>
          <span className="active-session-col-label">{currentExercise.isFunctional ? 'Trabajo / Reps' : 'Repeticiones'}</span>
          <span className="active-session-col-label">Lista</span>
        </div>
        {currentExercise.series.map((series, index) => <SessionSeriesRow key={`${currentExercise.id}-${index}`} index={index} series={series}
          next={index === nextSetIndex}
          functional={currentExercise.isFunctional} unit={weightUnit} suggestedWeight={currentExercise.suggestedPeso}
          suggestedReps={currentExercise.suggestedReps} saving={saving}
          onChange={(field, value) => handleSeriesFieldChange(currentIdx, index, field, value)}
          onDone={() => handleSeriesDone(currentIdx, index)} />)}

        {/* ── Exercise Guide & Info ── */}
        {(currentExercise.image_url || currentExercise.gif_url || currentExercise.video_url || currentExercise.description) && (
          <div className="active-session-guide-card">
            <div className="active-session-guide-content">
              {/* Left side: Image thumbnail */}
              {(currentExercise.image_url || currentExercise.gif_url) && (
                <button
                  type="button"
                  className="active-session-guide-thumbnail-container"
                  onClick={() => {
                    setActiveMediaType('image');
                    setShowFullImage(true);
                  }}
                  aria-label={`Ver imagen completa de ${currentExercise.nombre}`}
                  style={{ padding: 0 }}
                >
                  <img
                    src={currentExercise.image_url || currentExercise.gif_url || ''}
                    alt={currentExercise.nombre}
                    className="active-session-guide-thumbnail"
                  />
                  <span className="active-session-guide-zoom-badge">🔍</span>
                </button>
              )}
              
              {/* Right side: Actions & Video/Guide buttons */}
              <div className="active-session-guide-details">
                <span className="active-session-guide-title">Guía de ejecución</span>
                
                <div className="active-session-guide-actions">
                  {currentExercise.gif_url && (
                    <button
                      type="button"
                      className="active-session-guide-btn"
                      onClick={() => {
                        setActiveMediaType('gif');
                        setShowFullImage(true);
                      }}
                      style={{
                        background: 'rgba(145, 182, 161, 0.1)',
                        border: '1px solid rgba(145, 182, 161, 0.25)',
                        color: 'var(--theme-primary)'
                      }}
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: '4px' }}>
                        <polygon points="5 3 19 12 5 21 5 3"></polygon>
                      </svg>
                      Ver GIF
                    </button>
                  )}

                  {currentExercise.video_url && (
                    <a
                      href={currentExercise.video_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="active-session-guide-video-link"
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M23 7l-7 5 7 5V7z" />
                        <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
                      </svg>
                      Ver Video
                    </a>
                  )}
                  
                  {currentExercise.description && (
                    <button
                      className="active-session-guide-btn"
                      onClick={() => setShowGuideModal(true)}
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                      </svg>
                      Guía Teórica
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ── Feedback (shown when all series are done) ── */}
      {allSeriesDone && (
        <div className="active-session-feedback" style={{ position: 'relative' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <p className="active-session-feedback-title" style={{ margin: 0 }}>¿Cómo fue este ejercicio?</p>
            <button
              onClick={() => setShowFeedbackGuide(!showFeedbackGuide)}
              style={{
                background: showFeedbackGuide ? 'rgba(0, 242, 254, 0.15)' : 'rgba(255,255,255,0.05)',
                border: `1px solid ${showFeedbackGuide ? 'rgba(0, 242, 254, 0.4)' : 'rgba(255,255,255,0.1)'}`,
                color: showFeedbackGuide ? '#91b6a1' : '#a4b0a8',
                borderRadius: '6px', padding: '3px 8px', fontSize: '12px', fontWeight: 600, cursor: 'pointer',
                display: 'inline-flex', alignItems: 'center', gap: '4px', transition: 'all 0.2s'
              }}
            >
              <span>ℹ️</span> {showFeedbackGuide ? 'Ocultar Guía' : 'Guía de Feedback'}
            </button>
          </div>

          {/* Feedback Explanatory Guide Box */}
          {showFeedbackGuide && (
            <div style={{
              background: 'rgba(5, 8, 16, 0.95)', border: '1px solid rgba(0, 242, 254, 0.25)',
              borderRadius: '10px', padding: '12px', marginBottom: '14px', textAlign: 'left',
              fontSize: '12px', lineHeight: 1.45, color: '#e2e8f0', boxShadow: 'none',
              fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
            }}>
              <strong style={{ color: '#91b6a1', display: 'block', marginBottom: '6px', fontSize: '12px' }}>
                ¿Cómo responder según la ciencia de Evolution Lab?
              </strong>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div>
                  <span style={{ color: '#a5b4fc', fontWeight: 'bold' }}>Estímulo (Volumen & Congestión):</span>
                  <ul style={{ margin: '4px 0 0 12px', padding: 0, color: 'rgba(255,255,255,0.75)' }}>
                    <li><strong style={{ color: '#fff' }}>😐 Ninguno:</strong> No sentiste bombeo (pump) ni fatiga local en el músculo objetivo.</li>
                    <li><strong style={{ color: '#fff' }}>💪 Bueno:</strong> Sentiste una congestión retadora y fatiga en el músculo que querías trabajar.</li>
                    <li><strong style={{ color: '#fff' }}>🔥 Extremo:</strong> Fatiga local extrema o quemazón que limitó notablemente tus últimas series.</li>
                  </ul>
                </div>
                <div style={{ borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: '6px' }}>
                  <span style={{ color: '#a5b4fc', fontWeight: 'bold' }}>Recuperación (Al llegar hoy):</span>
                  <p style={{ margin: '4px 0', fontSize: '10.5px', color: '#a4b0a8' }}>
                    Evalúa cómo se sentía el músculo objetivo <strong>antes de iniciar la primera serie hoy</strong> (para aislarlo de la fatiga que sientes justo ahora al terminar). <em>(Nota: Si es tu primera sesión o vienes de un descanso, marca "Llegué Recuperado")</em>.
                  </p>
                  <ul style={{ margin: '4px 0 0 12px', padding: 0, color: 'rgba(255,255,255,0.75)' }}>
                    <li><strong style={{ color: '#fff' }}>✅ Llegué Recuperado:</strong> Te sentías fuerte, sin agujetas ni molestia residual en ese músculo al empezar.</li>
                    <li><strong style={{ color: '#fff' }}>⚡ Llegué Justo:</strong> El músculo se recuperó justo a tiempo para hoy, pero estuvo tenso o cansado hasta hace poco.</li>
                    <li><strong style={{ color: '#fff' }}>😫 Llegué Agotado:</strong> Tenías agujetas o una fatiga acumulada notable que afectó tu fuerza al iniciar.</li>
                  </ul>
                </div>
              </div>
            </div>
          )}

          {!currentExercise.isFunctional && (
            <div className="active-session-feedback-row">
              <span className="active-session-feedback-label">RIR (Serie exigente)</span>
              <div className="active-session-feedback-options">
                {([0, 1, 2, 3, 4] as const).map(val => {
                  const label = val === 0 ? '0 (Fallo)' : val === 4 ? '4+' : `${val}`;
                  const isSelected = (currentExercise.rirPercibido ?? 2) === val;
                  return (
                    <button
                      key={val}
                      type="button"
                      className={`active-session-feedback-btn${isSelected ? ' selected' : ''}`}
                      onClick={() => {
                        setExercises(prev => {
                          const copy = [...prev];
                          copy[currentIdx] = { ...copy[currentIdx], rirPercibido: val };
                          return copy;
                        });
                      }}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="active-session-feedback-row">
            <span className="active-session-feedback-label">Estímulo</span>
            <div className="active-session-feedback-options">
              {(['none', 'good', 'extreme'] as const).map(opt => (
                <button
                  key={opt}
                  className={`active-session-feedback-btn${currentExercise.feedback_estimulo === opt ? ' selected' : ''}`}
                  onClick={() => handleFeedbackChange(currentIdx, 'feedback_estimulo', opt)}
                >
                  {opt === 'none' ? '😐 Ninguno' : opt === 'good' ? '💪 Bueno' : '🔥 Extremo'}
                </button>
              ))}
            </div>
          </div>
          <div className="active-session-feedback-row">
            <span className="active-session-feedback-label">Recuperación (Al llegar)</span>
            <div className="active-session-feedback-options">
              {(['recovered', 'just_in_time', 'sore'] as const).map(opt => (
                <button
                  key={opt}
                  className={`active-session-feedback-btn${currentExercise.feedback_recuperacion === opt ? ' selected' : ''}`}
                  onClick={() => handleFeedbackChange(currentIdx, 'feedback_recuperacion', opt)}
                >
                  {opt === 'recovered' ? '✅ Llegué Recuperado' : opt === 'just_in_time' ? '⚡ Llegué Justo' : '😫 Llegué Agotado'}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── Feedback pendiente de ejercicios ya terminados dentro de una
           Súper Serie, cuyo turno ya pasó (el motor round-robin avanzó al
           compañero antes de que este panel alcanzara a mostrarse) ── */}
      {exercises.map((ex, idx) => {
        if (idx === currentIdx || !pendingFeedbackIds.includes(ex.id)) return null;
        return (
          <div key={ex.id} className="active-session-feedback" style={{ position: 'relative' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <p className="active-session-feedback-title" style={{ margin: 0 }}>
                ¿Cómo fue {ex.nombre}{ex.block_tag ? ` (${ex.block_tag})` : ''}?
              </p>
              <button
                onClick={() => setPendingFeedbackIds(prev => prev.filter(id => id !== ex.id))}
                style={{
                  background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)',
                  color: '#a4b0a8', borderRadius: '6px', padding: '3px 10px',
                  fontSize: '12px', fontWeight: 600, cursor: 'pointer',
                }}
              >
                ✓ Listo
              </button>
            </div>

            {!ex.isFunctional && (
              <div className="active-session-feedback-row">
                <span className="active-session-feedback-label">RIR (Serie exigente)</span>
                <div className="active-session-feedback-options">
                  {([0, 1, 2, 3, 4] as const).map(val => {
                    const label = val === 0 ? '0 (Fallo)' : val === 4 ? '4+' : `${val}`;
                    const isSelected = (ex.rirPercibido ?? 2) === val;
                    return (
                      <button
                        key={val}
                        type="button"
                        className={`active-session-feedback-btn${isSelected ? ' selected' : ''}`}
                        onClick={() => {
                          setExercises(prev => {
                            const copy = [...prev];
                            copy[idx] = { ...copy[idx], rirPercibido: val };
                            return copy;
                          });
                        }}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="active-session-feedback-row">
              <span className="active-session-feedback-label">Estímulo</span>
              <div className="active-session-feedback-options">
                {(['none', 'good', 'extreme'] as const).map(opt => (
                  <button
                    key={opt}
                    className={`active-session-feedback-btn${ex.feedback_estimulo === opt ? ' selected' : ''}`}
                    onClick={() => handleFeedbackChange(idx, 'feedback_estimulo', opt)}
                  >
                    {opt === 'none' ? '😐 Ninguno' : opt === 'good' ? '💪 Bueno' : '🔥 Extremo'}
                  </button>
                ))}
              </div>
            </div>
            <div className="active-session-feedback-row">
              <span className="active-session-feedback-label">Recuperación (Al llegar)</span>
              <div className="active-session-feedback-options">
                {(['recovered', 'just_in_time', 'sore'] as const).map(opt => (
                  <button
                    key={opt}
                    className={`active-session-feedback-btn${ex.feedback_recuperacion === opt ? ' selected' : ''}`}
                    onClick={() => handleFeedbackChange(idx, 'feedback_recuperacion', opt)}
                  >
                    {opt === 'recovered' ? '✅ Llegué Recuperado' : opt === 'just_in_time' ? '⚡ Llegué Justo' : '😫 Llegué Agotado'}
                  </button>
                ))}
              </div>
            </div>
          </div>
        );
      })}

      </ErrorBoundary>

      {/* ── Bottom Navigation ── */}
      <div className="active-session-bottom-nav">
        <button
          className="active-session-nav-btn"
          onClick={handlePrev}
          disabled={isFirst}
          aria-label="Ejercicio anterior"
        >
          ← Anterior
        </button>

        {isLast ? (
          <button
            className="active-session-finish-btn"
            onClick={handleSaveSession}
            disabled={saving || offlineOnly || draftError === 'changed'}
          >
            {saving ? 'Guardando...' : '✅ Finalizar sesión'}
          </button>
        ) : (
          <button
            className="active-session-nav-btn primary"
            onClick={handleNext}
            aria-label="Siguiente ejercicio"
          >
            Siguiente →
          </button>
        )}
      </div>
      {offlineOnly && <p className="workout-draft-warning">Puedes seguir entrenando. Para finalizar, vuelve a conectarte e inicia sesión.</p>}

      {/* ── Session Notes (inline, bottom) ── */}
      {isLast && (
        <div className="active-session-notes">
          <label style={{ fontSize: '12px', color: '#a4b0a8', fontWeight: 700, display: 'block', marginBottom: '6px', textTransform: 'none', letterSpacing: '0.05em' }}>
            Nota de sesión (opcional)
          </label>
          <textarea
            className="active-session-notes-input"
            value={sessionNotes}
            onChange={e => setSessionNotes(e.target.value)}
            placeholder="¿Cómo te sentiste hoy? Lesiones, motivación, sueño..."
            rows={2}
          />
        </div>
      )}

      {/* ── Full Screen Image Modal ── */}
      {showFullImage && (currentExercise.image_url || currentExercise.gif_url) && (
        // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- backdrop de modal: cierra al hacer click afuera (conveniencia de mouse); el diálogo de abajo ya tiene cierre con Escape y foco atrapado vía useModalA11y
        <div className="active-session-image-overlay" onClick={() => setShowFullImage(false)}>
          {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events -- ya tiene role="dialog" + Escape/foco atrapado vía useModalA11y; este onClick solo evita que el click se propague al backdrop */}
          <div
            ref={fullImageDialogRef}
            className="active-session-image-modal-content"
            role="dialog"
            aria-modal="true"
            aria-label={currentExercise.nombre}
            tabIndex={-1}
            onClick={e => e.stopPropagation()}
          >
            <button
              type="button"
              className="active-session-image-close"
              onClick={() => setShowFullImage(false)}
              aria-label="Cerrar vista previa"
            >
              ✕
            </button>
            
            {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- marco contenedor de proteccion contra clic derecho */}
            <div className="active-session-image-frame" onContextMenu={(e) => e.preventDefault()} onDragStart={(e) => e.preventDefault()} style={{ position: 'relative' }}>
              <img
                src={activeMediaType === 'image' ? (currentExercise.image_url || currentExercise.gif_url) : (currentExercise.gif_url || currentExercise.image_url)}
                alt={currentExercise.nombre}
                className="active-session-image-large protected-media"
                style={{ pointerEvents: 'none', userSelect: 'none' }}
              />
              {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- capa transparente de proteccion contra clic derecho */}
              <div className="media-protection-overlay" onContextMenu={(e) => e.preventDefault()} onDragStart={(e) => e.preventDefault()} />
            </div>

            <div className="active-session-image-footer">
              <p className="active-session-image-caption">{currentExercise.nombre}</p>
              {currentExercise.image_url && currentExercise.gif_url && (
                <button
                  type="button"
                  className="active-session-image-toggle-btn"
                  onClick={() => setActiveMediaType(prev => prev === 'image' ? 'gif' : 'image')}
                >
                  {activeMediaType === 'image' ? '🎬 Ver GIF' : '🖼️ Ver Foto'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Execution Guide Modal Overlay ── */}
      {showGuideModal && currentExercise.description && (
        // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- backdrop de modal: cierra al hacer click afuera (conveniencia de mouse); el diálogo de abajo ya tiene cierre con Escape y foco atrapado vía useModalA11y
        <div className="active-session-modal-overlay" onClick={() => setShowGuideModal(false)}>
          {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events -- ya tiene role="dialog" + Escape/foco atrapado vía useModalA11y; este onClick solo evita que el click se propague al backdrop */}
          <div
            ref={guideDialogRef}
            className="active-session-guide-modal-box"
            role="dialog"
            aria-modal="true"
            aria-labelledby="active-session-guide-modal-title"
            tabIndex={-1}
            onClick={e => e.stopPropagation()}
          >
            <div className="active-session-guide-modal-header">
              <h3 className="active-session-guide-modal-title" id="active-session-guide-modal-title">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: '8px', verticalAlign: '-1px' }}>
                  <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
                  <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
                </svg>
                Guía de Ejecución
              </h3>
              <button className="active-session-guide-modal-close" onClick={() => setShowGuideModal(false)}>&times;</button>
            </div>
            
            <h4 className="active-session-guide-modal-exercise-name">{currentExercise.nombre}</h4>
            
            <div className="active-session-guide-modal-body">
              {currentExercise.description}
            </div>
            
            <div className="active-session-guide-modal-footer">
              <button className="active-session-guide-modal-btn-confirm" onClick={() => setShowGuideModal(false)}>
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}

      {showExpressModal && (
        <WorkoutSupersetDialog
          exercises={exercises}
          currentId={currentExercise.id}
          onClose={() => setShowExpressModal(false)}
          onSave={handleChainSelectedExercises}
          onUngroup={handleUngroupBlock}
          onSwap={handleSwapPartnerInActiveSession}
          onAutomatic={handleApplyExpressMode}
        />
      )}
    </div>
  );
};

export default ActiveSession;
