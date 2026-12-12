// @vitest-environment happy-dom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearTrainerRosterPreload, loadTrainerRoster, preloadTrainerRoster } from '../../../lib/trainerRosterQuery';
import { useTrainerClients } from '../useTrainerClients';
import type { Profile } from '../../../types/database.types';

const { fetchData } = vi.hoisted(() => ({ fetchData: vi.fn<typeof fetch>() }));
vi.mock('../../../lib/supabaseClient', async () => {
  const { createClient } = await import('@supabase/supabase-js');
  return { supabase: createClient('https://trainer-team.example.test', 'test-key', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: fetchData },
  }) };
});

function pendingResponse() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>(done => { resolve = done; });
  return { promise, resolve };
}

describe('useTrainerClients', () => {
  afterEach(() => {
    clearTrainerRosterPreload();
    fetchData.mockReset();
  });

  it('reutiliza la lista precargada y la publica mientras la suscripción y los indicadores siguen pendientes', async () => {
    const trainer: Profile = { id: 'coach', nombre: 'Entrenador', email: 'coach@example.test', rol: 'entrenador' };
    const athlete: Profile = { id: 'athlete', nombre: 'Valeria', email: 'athlete@example.test', rol: 'cliente' };
    const membership = pendingResponse();
    const achievements = pendingResponse();
    const sections: string[] = [];
    const today = new Date().toISOString().slice(0, 10);
    fetchData.mockImplementation(async input => {
      const url = new URL(String(input));
      const table = url.pathname.split('/').at(-1)!;
      sections.push(table);
      if (table === 'profiles') {
        return url.searchParams.has('id') ? membership.promise : Response.json([athlete]);
      }
      if (table === 'gamificacion') {
        expect(url.searchParams.get('select')).toBe('cliente_id');
        return achievements.promise;
      }
      if (table === 'sesiones_historial') return Response.json([{ cliente_id: athlete.id, fecha: today }]);
      throw new Error('Consulta inesperada: ' + table);
    });

    preloadTrainerRoster(trainer.id);
    await waitFor(() => expect(sections).toEqual(['profiles']));
    const showToast = vi.fn();
    const setSubscription = vi.fn();
    const { result } = renderHook(() => useTrainerClients(trainer, showToast, setSubscription));
    act(() => { void result.current.fetchClientes(); });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.filteredClientes).toEqual([athlete]);
    expect(result.current.loadingIndicators).toBe(true);
    expect(setSubscription).not.toHaveBeenCalled();

    membership.resolve(Response.json([{ suscripcion_plan: 'profesional', suscripcion_estado: 'activo' }]));
    achievements.resolve(Response.json([{ cliente_id: athlete.id }, { cliente_id: athlete.id }]));
    await waitFor(() => expect(result.current.loadingIndicators).toBe(false));
    expect(result.current.clientesLogros[athlete.id]).toBe(2);
    expect(result.current.clientesRachas[athlete.id]?.actual).toBe(1);
    expect(setSubscription).toHaveBeenCalledWith({ plan: 'profesional', estado: 'activo', expira_at: null });
    expect(sections.sort()).toEqual(['gamificacion', 'profiles', 'profiles', 'sesiones_historial']);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('vuelve a consultar si la precarga falló', async () => {
    const athlete: Profile = { id: 'athlete', nombre: 'Valeria', email: 'athlete@example.test', rol: 'cliente' };
    fetchData.mockResolvedValueOnce(Response.json({ message: 'Consulta fallida' }, { status: 400 }))
      .mockResolvedValueOnce(Response.json([athlete]));

    preloadTrainerRoster('coach');
    const signal = new AbortController().signal;
    await expect(loadTrainerRoster('coach', signal)).resolves.toEqual([athlete]);
    expect(fetchData).toHaveBeenCalledTimes(2);
  });

  it('no entrega la precarga a otro entrenador y permite forzar una consulta nueva', async () => {
    const requests: string[] = [];
    fetchData.mockImplementation(async input => {
      const id = new URL(String(input)).searchParams.get('entrenador_id');
      requests.push(id ?? '');
      return Response.json([{ id, nombre: id }]);
    });

    preloadTrainerRoster('first');
    await waitFor(() => expect(requests).toEqual(['eq.first']));
    const signal = new AbortController().signal;
    await expect(loadTrainerRoster('second', signal)).resolves.toEqual([{ id: 'eq.second', nombre: 'eq.second' }]);
    await expect(loadTrainerRoster('first', signal, true)).resolves.toEqual([{ id: 'eq.first', nombre: 'eq.first' }]);
    expect(requests).toEqual(['eq.first', 'eq.second', 'eq.first']);
  });
});
