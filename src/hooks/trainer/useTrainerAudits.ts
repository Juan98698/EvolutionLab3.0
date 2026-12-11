import { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { supabase } from '../../lib/supabaseClient';
import { Profile } from '../../types/database.types';
import type { Notification } from '../../lib/overload';
import { fetchTrainerProgressAlerts } from '../../lib/trainerAlerts';
import { buildAuditProgression, type AuditSession } from '../../lib/auditProgression';

export const useTrainerAudits = (
  profile: Profile | null,
  showToast: (msg: string, type: 'success' | 'error' | 'info') => void,
  auditVisible: boolean
) => {
  const [actividades, setActividades] = useState<AuditSession[]>([]);
  const [alertasClientes, setAlertasClientes] = useState<Record<string, Notification[]>>({});
  const [loadingAuditoria, setLoadingAuditoria] = useState(false);
  const [hasLoadedAudit, setHasLoadedAudit] = useState(false);
  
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
    setHasLoadedAudit(false);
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

      const progress = clientIds.length ? await fetchTrainerProgressAlerts(clientIds, controller.signal) : {};
      if (!controller.signal.aborted) {
        setAlertasClientes(progress);
        setHasLoadedAudit(true);
      }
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
    hasLoadedAudit,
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
