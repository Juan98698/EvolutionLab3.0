import { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { supabase } from '../../lib/supabaseClient';
import { Profile } from '../../types/database.types';
import { analizarSobrecargaProgresiva, Session, Notification } from '../../lib/overload';
import { DEFAULT_RULES } from '../../lib/rules';
import { resolveOverloadRules, resolveOverloadConfig } from '../../lib/sessions';
import { buildAuditProgression, type AuditSession } from '../../lib/auditProgression';

export const useTrainerAudits = (
  profile: Profile | null,
  showToast: (msg: string, type: 'success' | 'error' | 'info') => void,
  auditVisible: boolean
) => {
  const [actividades, setActividades] = useState<AuditSession[]>([]);
  const [alertasClientes, setAlertasClientes] = useState<Record<string, Notification[]>>({});
  const [loadingAuditoria, setLoadingAuditoria] = useState(false);
  
  const [selectedAnalysisClient, setSelectedAnalysisClient] = useState<string>('all');
  const [selectedAnalysisExercise, setSelectedAnalysisExercise] = useState<string>('all');
  const [auditViewMode, setAuditViewMode] = useState<'cronologica' | 'ejercicio'>('cronologica');
  const [expandedActividades, setExpandedActividades] = useState<Record<string, boolean>>({});

  // Ref estable para showToast: evita que fetchAuditoria cambie de identidad
  // cada render (mismo patrón aplicado en useTrainerClients).
  const showToastRef = useRef(showToast);
  useEffect(() => { showToastRef.current = showToast; });

  const trainerId = profile?.id;
  const requestRef = useRef<{ trainerId: string; controller: AbortController } | null>(null);

  useEffect(() => {
    setActividades([]);
    setAlertasClientes({});
    setLoadingAuditoria(false);
    return () => {
      const request = requestRef.current;
      if (request && request.trainerId === trainerId) {
        request.controller.abort();
        requestRef.current = null;
      }
    };
  }, [trainerId]);

  const fetchAuditoria = useCallback(async (force = false) => {
    if (!trainerId) return;
    const previous = requestRef.current;
    if (previous?.trainerId === trainerId && !force) return;
    previous?.controller.abort();
    const controller = new AbortController();
    const request = { trainerId, controller };
    requestRef.current = request;

    setLoadingAuditoria(true);
    try {
      const { data: sesiones, error: errorSesiones } = await supabase
        .from('sesiones_historial')
        .select(`
          id,
          fecha,
          notas_generales,
          express_mode,
          express_blocks,
          cliente_id,
          profiles!inner(id, nombre, entrenador_id),
          sesiones_ejercicios(*)
        `)
        .eq('profiles.entrenador_id', trainerId)
        .order('fecha', { ascending: false })
        .limit(30)
        .abortSignal(controller.signal);

      if (errorSesiones) throw errorSesiones;

      if (controller.signal.aborted) return;
      const actList: AuditSession[] = (sesiones || []).map(session => ({
        ...session,
        profiles: Array.isArray(session.profiles) ? session.profiles[0] : session.profiles,
      }));
      setActividades(actList);

      const clientIds = Array.from(new Set(actList.map(session => session.cliente_id)));

      if (clientIds.length === 0) {
        setAlertasClientes({});
        return;
      }

      const [exerciseResponse, planResponse] = await Promise.all([
        supabase
          .from('sesiones_ejercicios')
          .select('*, sesiones_historial!inner(fecha, cliente_id)')
          .in('sesiones_historial.cliente_id', clientIds)
          .order('created_at', { ascending: true })
          .abortSignal(controller.signal),
        supabase
          .from('planes')
          .select('cliente_id, datos_plan')
          .in('cliente_id', clientIds)
          .eq('activo', true)
          .abortSignal(controller.signal),
      ]);
      if (controller.signal.aborted) return;
      if (exerciseResponse.error) throw exerciseResponse.error;
      if (planResponse.error) throw planResponse.error;
      const ejerData = exerciseResponse.data;
      const plansData = planResponse.data;

      const ejerciciosPorCliente: Record<string, Session[]> = {};
      if (ejerData) {
        ejerData.forEach((s: any) => {
          const cid = s.sesiones_historial?.cliente_id;
          if (!cid) return;
          if (!ejerciciosPorCliente[cid]) {
            ejerciciosPorCliente[cid] = [];
          }
          if (ejerciciosPorCliente[cid].length < 200) {
            ejerciciosPorCliente[cid].push({
              id: s.id,
              fecha: s.sesiones_historial?.fecha || '',
              ejercicio: s.nombre_ejercicio,
              peso: s.peso != null ? Number(s.peso) : null,
              rpe_rir: s.rpe_rir != null ? Number(s.rpe_rir) : null,
              series_reps: Array.isArray(s.series_reps) ? s.series_reps : [],
              descanso: Number(s.descanso) || 90,
              volumen: s.volumen != null ? Number(s.volumen) : null,
              rm_estimado: s.rm_estimado != null ? Number(s.rm_estimado) : null,
              grupo: s.grupo_muscular || 'General',
            });
          }
        });
      }

      const planMap: Record<string, { rules: any[]; config: any; exercises: any[] }> = {};
      if (plansData) {
        plansData.forEach((p) => {
          const datosPlan = p.datos_plan as any;
          const trackerRules = datosPlan?.trackerRules || [];
          const trackerConfig = datosPlan?.trackerConfig || {};
          const exercises: any[] = [];
          if (datosPlan?.trainingDays) {
            datosPlan.trainingDays.forEach((d: any) => {
              if (d.exercises) {
                exercises.push(...d.exercises);
              }
            });
          }
          planMap[p.cliente_id] = {
            rules: resolveOverloadRules(trackerRules),
            config: resolveOverloadConfig(trackerConfig),
            exercises
          };
        });
      }

      const mapaAlertas: Record<string, Notification[]> = {};
      clientIds.forEach((cid) => {
        const clientSessions = ejerciciosPorCliente[cid] || [];
        if (clientSessions.length > 0) {
          const resolved = planMap[cid] || {
            rules: DEFAULT_RULES,
            config: {},
            exercises: []
          };
          mapaAlertas[cid] = analizarSobrecargaProgresiva(clientSessions, resolved.rules, resolved.config, resolved.exercises);
        } else {
          mapaAlertas[cid] = [];
        }
      });

      setAlertasClientes(mapaAlertas);
    } catch (err: any) {
      if (controller.signal.aborted) return;
      requestRef.current = null;
      console.error('Error al cargar auditoría:', err);
      showToastRef.current('Error al cargar la actividad: ' + err.message, 'error');
    } finally {
      if (!controller.signal.aborted) setLoadingAuditoria(false);
    }
  }, [trainerId]);

  const mostRecentSessionIds = useMemo(() => {
    const seenClients = new Set<string>();
    const ids = new Set<string>();
    actividades.forEach((sesion) => {
      if (sesion.cliente_id && !seenClients.has(sesion.cliente_id)) {
        seenClients.add(sesion.cliente_id);
        ids.add(sesion.id);
      }
    });
    return ids;
  }, [actividades]);

  const aplanadosEjercicios = useMemo(
    () => auditVisible && auditViewMode === 'ejercicio' ? buildAuditProgression(actividades) : [],
    [actividades, auditVisible, auditViewMode],
  );

  const availableExercisesForFilter = useMemo(() => {
    const set = new Set<string>();
    aplanadosEjercicios.forEach(r => {
      if (selectedAnalysisClient === 'all' || r.cliente_id === selectedAnalysisClient) {
        set.add(r.ejercicio);
      }
    });
    return Array.from(set).sort();
  }, [aplanadosEjercicios, selectedAnalysisClient]);

  const filasFiltradasProgresion = useMemo(() => {
    return aplanadosEjercicios.filter(r => {
      const matchClient = selectedAnalysisClient === 'all' || r.cliente_id === selectedAnalysisClient;
      const matchEx = selectedAnalysisExercise === 'all' || r.ejercicio.toLowerCase() === selectedAnalysisExercise.toLowerCase();
      return matchClient && matchEx;
    });
  }, [aplanadosEjercicios, selectedAnalysisClient, selectedAnalysisExercise]);

  return {
    actividades,
    alertasClientes,
    loadingAuditoria,
    fetchAuditoria,
    mostRecentSessionIds,
    aplanadosEjercicios,
    availableExercisesForFilter,
    filasFiltradasProgresion,
    selectedAnalysisClient,
    setSelectedAnalysisClient,
    selectedAnalysisExercise,
    setSelectedAnalysisExercise,
    auditViewMode,
    setAuditViewMode,
    expandedActividades,
    setExpandedActividades
  };
};
