import type { PlanData, Rule } from '../types/database.types';
import { analizarSobrecargaProgresiva } from './overload';
import type { Notification, Session } from './overload';
import { resolveOverloadConfig, resolveOverloadRules } from './sessions';
import { supabase } from './supabaseClient';

const CLIENT_PAGE_SIZE = 100;
const EXERCISE_LIMIT = 200;
const PARALLEL_CLIENTS = 6;
const DAY_MS = 86_400_000;

interface AlertClientRow {
  id: string;
  nombre: string;
  latest_session: { fecha: string }[];
  session_totals: { count: number }[];
}

interface ExerciseLogRow {
  id: string;
  nombre_ejercicio: string;
  peso: number | string | null;
  rpe_rir: number | string | null;
  series_reps: number[] | null;
  descanso: number | string | null;
  volumen: number | string | null;
  rm_estimado: number | string | null;
  grupo_muscular: string | null;
  sesiones_historial: { fecha: string };
}

export interface ClientAlert {
  clienteId: string;
  clienteNombre: string;
  alertas: Notification[];
  totalSesiones: number;
  ultimaSesion: string | null;
  diasInactivo: number;
}

async function fetchRecentExercises(clientId: string, signal: AbortSignal): Promise<Session[]> {
  const { data, error } = await supabase
    .from('sesiones_ejercicios')
    .select('id, nombre_ejercicio, peso, rpe_rir, series_reps, descanso, volumen, rm_estimado, grupo_muscular, sesiones_historial!inner(fecha)')
    .eq('sesiones_historial.cliente_id', clientId)
    .order('sesiones_historial(fecha)', { ascending: false })
    .order('created_at', { ascending: false, nullsFirst: false })
    .order('id', { ascending: false })
    .limit(EXERCISE_LIMIT)
    .abortSignal(signal);

  if (error) throw error;
  // Select the most recent rows first, then pass ties in chronological order to the analyzer.
  return ((data || []) as unknown as ExerciseLogRow[]).slice().reverse().map(row => ({
    id: row.id,
    fecha: row.sesiones_historial.fecha,
    ejercicio: row.nombre_ejercicio,
    peso: row.peso == null ? null : Number(row.peso),
    rpe_rir: row.rpe_rir == null ? null : Number(row.rpe_rir),
    series_reps: Array.isArray(row.series_reps) ? row.series_reps : [],
    descanso: Number(row.descanso) || 90,
    volumen: row.volumen == null ? null : Number(row.volumen),
    rm_estimado: row.rm_estimado == null ? null : Number(row.rm_estimado),
    grupo: row.grupo_muscular || 'General',
  }));
}

async function fetchRecentByClient(clientIds: string[], signal: AbortSignal) {
  const recent = new Map<string, Session[]>();
  for (let offset = 0; offset < clientIds.length; offset += PARALLEL_CLIENTS) {
    signal.throwIfAborted();
    await Promise.all(clientIds.slice(offset, offset + PARALLEL_CLIENTS).map(async id => {
      recent.set(id, await fetchRecentExercises(id, signal));
    }));
  }
  return recent;
}

export async function fetchTrainerProgressAlerts(clientIds: string[], signal: AbortSignal): Promise<Record<string, Notification[]>> {
  if (!clientIds.length) return {};
  const [recent, plans] = await Promise.all([
    fetchRecentByClient(clientIds, signal),
    supabase.from('planes').select('cliente_id, datos_plan').in('cliente_id', clientIds).eq('activo', true).abortSignal(signal),
  ]);
  if (plans.error) throw plans.error;
  const activePlans = new Map<string, PlanData>((plans.data || []).map(row => [row.cliente_id, row.datos_plan]));

  return Object.fromEntries(clientIds.map(id => {
    const plan = activePlans.get(id);
    const rules = resolveOverloadRules(plan?.trackerRules as Rule[] | undefined);
    const config = resolveOverloadConfig(plan?.trackerConfig);
    const exercises = plan?.trainingDays?.flatMap(day => day.exercises || []) || [];
    return [id, analizarSobrecargaProgresiva(recent.get(id) || [], rules, config, exercises)];
  }));
}

export async function fetchTrainerAlerts(trainerId: string, signal: AbortSignal, now = new Date()): Promise<ClientAlert[]> {
  const clients: ClientAlert[] = [];
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());

  for (let offset = 0; ; offset += CLIENT_PAGE_SIZE) {
    signal.throwIfAborted();
    const { data, error } = await supabase
      .from('profiles')
      .select('id, nombre, latest_session:sesiones_historial(fecha), session_totals:sesiones_historial(count)')
      .eq('rol', 'cliente')
      .eq('entrenador_id', trainerId)
      .order('nombre')
      .order('id')
      .order('fecha', { referencedTable: 'latest_session', ascending: false })
      .limit(1, { referencedTable: 'latest_session' })
      .range(offset, offset + CLIENT_PAGE_SIZE - 1)
      .abortSignal(signal);

    if (error) throw error;
    const rows = (data || []) as unknown as AlertClientRow[];
    const progress = await fetchTrainerProgressAlerts(rows.filter(row => row.latest_session?.length).map(row => row.id), signal);
    for (const row of rows) {
      const latest = row.latest_session?.[0]?.fecha ?? null;
      clients.push({
        clienteId: row.id,
        clienteNombre: row.nombre,
        alertas: progress[row.id] || [],
        totalSesiones: row.session_totals?.[0]?.count ?? 0,
        ultimaSesion: latest,
        diasInactivo: latest === null ? -1 : Math.max(0, (today - Date.parse(latest)) / DAY_MS),
      });
    }
    if (rows.length < CLIENT_PAGE_SIZE) return clients;
  }
}
