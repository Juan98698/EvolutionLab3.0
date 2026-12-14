import { idbUpdate, idbValuesWithPrefix } from './indexedDbStore';
import { supabase } from './supabaseClient';
import type { IntakeData, IntakeRecord } from './nutritionIntake';

export type LocalIntake = IntakeRecord & { pending: boolean };
const ownerPrefix = (owner: string) => `nutrition_intake:${owner}:`;
const datePrefix = (owner: string, date: string) => `${ownerPrefix(owner)}${date}:`;
const recordKey = (record: IntakeRecord) => datePrefix(record.cliente_id, record.fecha) + record.clave;
const syncing = new Map<string, Promise<void>>();

export const readLocalIntake = (owner: string, date: string) => idbValuesWithPrefix<LocalIntake>(datePrefix(owner, date));

export async function fetchNutritionIntake(owner: string, from: string, to: string, signal?: AbortSignal): Promise<IntakeRecord[]> {
  const rows: IntakeRecord[] = [];
  const size = 200;
  for (let start = 0; ; start += size) {
    const query = supabase.from('registros_consumo_nutricional').select('cliente_id, fecha, clave, datos, modificado_at, operacion')
      .eq('cliente_id', owner).gte('fecha', from).lte('fecha', to)
      .order('fecha').order('clave').range(start, start + size - 1);
    const { data, error } = await (signal ? query.abortSignal(signal) : query);
    if (error) throw error;
    rows.push(...(data as IntakeRecord[]));
    if (data.length < size) return rows;
  }
}

export async function saveIntakeLocally(owner: string, date: string, slot: string, datos: IntakeData | null): Promise<void> {
  const key = datePrefix(owner, date) + slot;
  await idbUpdate<LocalIntake>(key, previous => ({
    cliente_id: owner, fecha: date, clave: slot, datos,
    modificado_at: new Date(Math.max(Date.now(), Date.parse(previous?.modificado_at ?? '') + 1 || 0)).toISOString(),
    operacion: crypto.randomUUID(), pending: true,
  }));
}

async function acceptRemote(row: IntakeRecord) {
  await idbUpdate<LocalIntake>(recordKey(row), previous => {
    if (previous) {
      const difference = Date.parse(previous.modificado_at) - Date.parse(row.modificado_at);
      if (difference > 0 || (difference === 0 && previous.operacion > row.operacion)) return previous;
    }
    return { ...row, pending: false };
  });
}

export async function refreshLocalIntake(owner: string, date: string, signal: AbortSignal) {
  const records = await fetchNutritionIntake(owner, date, date, signal);
  await Promise.all(records.map(acceptRemote));
}

async function flush(owner: string) {
  const attempted = new Set<string>();
  let failed = false;
  while (navigator.onLine) {
    const stored = await idbValuesWithPrefix<LocalIntake>(ownerPrefix(owner));
    const work = stored.filter(row => row.pending && !attempted.has(row.operacion));
    if (!work.length) break;
    for (const row of work) {
      attempted.add(row.operacion);
      try {
        const { data, error } = await supabase.rpc('registrar_consumo_nutricional', {
          p_cliente_id: owner, p_fecha: row.fecha, p_clave: row.clave,
          p_datos: row.datos, p_modificado_at: row.modificado_at, p_operacion: row.operacion,
        });
        if (error || !data) throw error ?? new Error('No se confirmó el registro.');
        await acceptRemote(data as IntakeRecord);
      } catch {
        failed = true;
      }
    }
  }
  if (failed) throw new Error('Quedaron alimentos pendientes de sincronizar.');
}

export function syncPendingIntake(owner: string): Promise<void> {
  const running = syncing.get(owner);
  if (running) return running;
  const request = flush(owner).finally(() => syncing.delete(owner));
  syncing.set(owner, request);
  return request;
}
