import type { Profile } from '../types/database.types';
import { markStartup } from './startupPerformance';
import { supabase } from './supabaseClient';

async function queryTrainerRoster(trainerId: string, signal: AbortSignal): Promise<Profile[]> {
  markStartup('trainer-roster-request');
  const { data, error } = await supabase.from('profiles').select('*')
    .eq('rol', 'cliente').eq('entrenador_id', trainerId)
    .order('nombre', { ascending: true }).abortSignal(signal);
  if (error) throw error;
  if (!signal.aborted) markStartup('trainer-roster-settled');
  return data ?? [];
}

let startupRoster: {
  trainerId: string;
  expiresAt: number;
  controller: AbortController;
  request: Promise<Profile[]>;
} | undefined;

export function clearTrainerRosterPreload() {
  startupRoster?.controller.abort();
  startupRoster = undefined;
}

export function preloadTrainerRoster(trainerId: string) {
  const now = Date.now();
  if (startupRoster?.trainerId === trainerId && startupRoster.expiresAt > now) return;
  clearTrainerRosterPreload();
  const controller = new AbortController();
  const request = queryTrainerRoster(trainerId, controller.signal);
  // The dashboard owns the retry and error UI, even if the request fails before mounting.
  void request.catch(() => {});
  startupRoster = { trainerId, expiresAt: now + 30_000, controller, request };
}

export async function loadTrainerRoster(trainerId: string, signal: AbortSignal, forceRefresh = false) {
  const preload = startupRoster;
  if (preload?.trainerId !== trainerId) return queryTrainerRoster(trainerId, signal);

  startupRoster = undefined;
  if (forceRefresh || preload.expiresAt <= Date.now()) {
    preload.controller.abort();
    return queryTrainerRoster(trainerId, signal);
  }

  const abortPreload = () => preload.controller.abort();
  if (signal.aborted) abortPreload();
  signal.addEventListener('abort', abortPreload, { once: true });
  try {
    return await preload.request;
  } catch (error) {
    if (signal.aborted) throw error;
    return queryTrainerRoster(trainerId, signal);
  } finally {
    signal.removeEventListener('abort', abortPreload);
  }
}
