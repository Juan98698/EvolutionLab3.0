import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabaseClient';
import { persistPlanSnapshot } from '../lib/planCache';
import { activateSessionCache, writeSessionsToCache, readSessionsFromCache, syncOfflineSessions } from '../lib/sessions';
import { autoRegulatePlanForNextWeek } from '../lib/periodizationEngine';
import { isFunctionalExercise, lbsToKg } from '../lib/exerciseUtils';
import type { ActiveExercise, WorkoutDraft } from '../lib/workoutDraft';
import type { PlanData, ExpressBlockAudit } from '../types/database.types';
import type { useWorkoutDraftPersistence } from './useWorkoutDraftPersistence';

interface Options {
  ownerId: string;
  plan: PlanData | null;
  exercises: ActiveExercise[];
  sessionNotes: string;
  expressBlocksAudit: ExpressBlockAudit[];
  weightUnit: WorkoutDraft['weightUnit'];
  offlineOnly: boolean;
  persistence: Pick<ReturnType<typeof useWorkoutDraftPersistence>, 'beginSave' | 'isCurrent' | 'clearAfterSave' | 'endSave'>;
}

export function useFinalizeWorkout({ ownerId, plan, exercises, sessionNotes, expressBlocksAudit, weightUnit, offlineOnly, persistence }: Options) {
  const navigate = useNavigate();
  const [saving, setSaving] = useState(false);
  const { beginSave, isCurrent, clearAfterSave, endSave } = persistence;
  const expressModeActive = expressBlocksAudit.length > 0;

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

  return { saving, handleSaveSession };
}
