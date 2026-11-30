// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Profile } from '../../../types/database.types';
import { useTrainerAudits } from '../useTrainerAudits';

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('../../../lib/supabaseClient', () => ({ supabase: { from } }));

interface Response {
  data: unknown[] | null;
  error: Error | null;
}

function request() {
  let resolve!: (result: Response) => void;
  const result = new Promise<Response>(done => { resolve = done; });
  const query = {
    select: () => query,
    eq: () => query,
    in: () => query,
    order: () => query,
    limit: () => query,
    abortSignal: vi.fn((_signal: AbortSignal) => result),
  };
  return { resolve, query };
}

const profile: Profile = { id: 'coach-1', nombre: 'Coach', email: 'coach@example.test', rol: 'entrenador', created_at: '2026-06-01' };
const history = { id: 'session-1', cliente_id: 'athlete-1', fecha: '2026-06-02', profiles: { nombre: 'Atleta' } };

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('useTrainerAudits', () => {
  it('reuses a pending or successfully empty request and refreshes explicitly', async () => {
    const initial = request();
    const refresh = request();
    from.mockReturnValueOnce(initial.query).mockReturnValueOnce(refresh.query);
    const { result } = renderHook(() => useTrainerAudits(profile, vi.fn(), true));

    act(() => { void result.current.fetchAuditoria(); void result.current.fetchAuditoria(); });
    expect(from).toHaveBeenCalledTimes(1);
    await act(async () => initial.resolve({ data: [], error: null }));
    expect(result.current.loadingAuditoria).toBe(false);
    await act(async () => result.current.fetchAuditoria());
    expect(from).toHaveBeenCalledTimes(1);

    act(() => { void result.current.fetchAuditoria(true); });
    expect(from).toHaveBeenCalledTimes(2);
    await act(async () => refresh.resolve({ data: [], error: null }));
  });

  it('starts the exercise and plan lookups together and ignores an old trainer result', async () => {
    const initial = request();
    const exercises = request();
    const plans = request();
    from.mockImplementation((table: string) => ({
      sesiones_historial: initial.query,
      sesiones_ejercicios: exercises.query,
      planes: plans.query,
    })[table]);
    const showToast = vi.fn();
    const { result, rerender } = renderHook(
      ({ trainer }) => useTrainerAudits(trainer, showToast, true),
      { initialProps: { trainer: profile } },
    );
    act(() => { void result.current.fetchAuditoria(); });
    await act(async () => initial.resolve({ data: [history], error: null }));
    await waitFor(() => {
      expect(exercises.query.abortSignal).toHaveBeenCalledOnce();
      expect(plans.query.abortSignal).toHaveBeenCalledOnce();
    });
    expect(result.current.actividades).toEqual([history]);

    rerender({ trainer: { ...profile, id: 'coach-2' } });
    expect(result.current.actividades).toEqual([]);
    expect(initial.query.abortSignal.mock.calls[0][0].aborted).toBe(true);
    await act(async () => {
      exercises.resolve({ data: null, error: new Error('old request') });
      plans.resolve({ data: [], error: null });
    });
    expect(showToast).not.toHaveBeenCalled();
    expect(result.current.alertasClientes).toEqual({});
  });
});
