import { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { supabase } from '../../lib/supabaseClient';
import { Profile } from '../../types/database.types';
import { markStartup } from '../../lib/startupPerformance';

const FETCH_THROTTLE_MS = 5 * 60 * 1000;

type TrainerSubscription = { plan: string; estado: string; expira_at: string | null };
type IndicatorTeam = { trainerId: string; athleteIds: string[] };

function calcularRachaLocal(sessions: { fecha: string }[]): { actual: number; maxima: number } {
  const dates = [...new Set(sessions.map((session) => session.fecha))].sort();
  if (dates.length === 0) return { actual: 0, maxima: 0 };

  const dayMs = 24 * 60 * 60 * 1000;
  let maxStreak = 1;
  let currentStreak = 1;
  for (let index = 1; index < dates.length; index++) {
    const elapsed = new Date(dates[index]).getTime() - new Date(dates[index - 1]).getTime();
    currentStreak = Math.round(elapsed / dayMs) <= 4 ? currentStreak + 1 : 1;
    maxStreak = Math.max(maxStreak, currentStreak);
  }

  const elapsedSinceLast = Date.now() - new Date(dates[dates.length - 1]).getTime();
  return { actual: Math.round(elapsedSinceLast / dayMs) <= 4 ? currentStreak : 0, maxima: maxStreak };
}

export const useTrainerClients = (
  profile: Profile | null,
  showToast: (msg: string, type: 'success' | 'error' | 'info') => void,
  setTrainerSubscription?: (sub: TrainerSubscription) => void,
) => {
  const [clientes, setClientes] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [clientesLogros, setClientesLogros] = useState<Record<string, number>>({});
  const [clientesRachas, setClientesRachas] = useState<Record<string, { actual: number; maxima: number }>>({});
  const [loadingIndicators, setLoadingIndicators] = useState(false);
  const [indicatorTeam, setIndicatorTeam] = useState<IndicatorTeam | null>(null);

  const trainerId = profile?.id;
  const lastFetchedAt = useRef(0);
  const rosterRequest = useRef<AbortController | null>(null);
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  useEffect(() => {
    lastFetchedAt.current = 0;
    setClientes([]);
    setIndicatorTeam(null);
    setClientesLogros({});
    setClientesRachas({});
    setLoading(true);
    setLoadingIndicators(false);
    return () => rosterRequest.current?.abort();
  }, [trainerId]);

  const fetchClientes = useCallback(async (forceRefresh = false) => {
    if (!trainerId) return;
    if (!forceRefresh && lastFetchedAt.current && Date.now() - lastFetchedAt.current < FETCH_THROTTLE_MS) return;

    rosterRequest.current?.abort();
    const controller = new AbortController();
    rosterRequest.current = controller;
    const { signal } = controller;
    setLoading(true);

    if (setTrainerSubscription) {
      void Promise.resolve(supabase.from('profiles')
        .select('suscripcion_plan, suscripcion_estado, suscripcion_expira_at')
        .eq('id', trainerId).abortSignal(signal).maybeSingle())
        .then(({ data, error }) => {
          if (signal.aborted || error || !data) return;
          setTrainerSubscription({
            plan: data.suscripcion_plan || 'free',
            estado: data.suscripcion_estado || 'activo',
            expira_at: data.suscripcion_expira_at || null,
          });
        }).catch(() => {});
    }

    try {
      markStartup('trainer-roster-request');
      const { data, error } = await supabase.from('profiles').select('*')
        .eq('rol', 'cliente').eq('entrenador_id', trainerId)
        .order('nombre', { ascending: true }).abortSignal(signal);
      if (signal.aborted) return;
      if (error) throw error;

      const athletes = data ?? [];
      setClientes(athletes);
      setLoadingIndicators(athletes.length > 0);
      setIndicatorTeam({ trainerId, athleteIds: athletes.map(({ id }) => id) });
      lastFetchedAt.current = Date.now();
    } catch (error) {
      if (signal.aborted) return;
      console.error('Error al cargar clientes:', error);
      showToastRef.current('No se pudo cargar la lista de atletas.', 'error');
    } finally {
      if (!signal.aborted) {
        markStartup('trainer-roster-settled');
        setLoading(false);
      }
    }
  }, [trainerId, setTrainerSubscription]);

  // Arranca las consultas secundarias una vez que React publica la lista.
  useEffect(() => {
    if (!indicatorTeam || indicatorTeam.trainerId !== trainerId) return;
    const { athleteIds } = indicatorTeam;
    if (athleteIds.length === 0) {
      setClientesLogros({});
      setClientesRachas({});
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;
    async function loadIndicators() {
      try {
        const [achievements, sessions] = await Promise.all([
          supabase.from('gamificacion').select('cliente_id').in('cliente_id', athleteIds).abortSignal(signal),
          supabase.from('sesiones_historial').select('cliente_id, fecha').in('cliente_id', athleteIds).abortSignal(signal),
        ]);
        if (signal.aborted) return;

        const totals: Record<string, number> = {};
        for (const { cliente_id } of achievements.data ?? []) {
          totals[cliente_id] = (totals[cliente_id] ?? 0) + 1;
        }
        const byAthlete = new Map<string, { fecha: string }[]>();
        for (const session of sessions.data ?? []) {
          const athleteSessions = byAthlete.get(session.cliente_id);
          if (athleteSessions) athleteSessions.push(session);
          else byAthlete.set(session.cliente_id, [session]);
        }
        setClientesLogros(totals);
        setClientesRachas(Object.fromEntries(athleteIds.map(id => [id, calcularRachaLocal(byAthlete.get(id) ?? [])])));
      } catch (error) {
        if (!signal.aborted) console.warn('Error al cargar indicadores del equipo:', error);
      } finally {
        if (!signal.aborted) setLoadingIndicators(false);
      }
    }

    void loadIndicators();
    return () => controller.abort();
  }, [indicatorTeam, trainerId]);

  const filteredClientes = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return clientes;
    return clientes.filter(
      (client) => client.nombre.toLowerCase().includes(q) || client.email?.toLowerCase().includes(q),
    );
  }, [clientes, searchQuery]);

  return { clientes, setClientes, loading, searchQuery, setSearchQuery, filteredClientes, clientesLogros, clientesRachas, loadingIndicators, fetchClientes };
};
