// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAthletePlan } from '../useAthletePlan';
import { preloadAthletePlan } from '../../lib/athletePlanQuery';
import type { DeloadReviewResult, PeriodizationConfig, PlanData, VolumeProposal } from '../../types/database.types';
import { PERIODIZATION_SYNCED_EVENT } from '../../lib/planCache';

const { limit, channel } = vi.hoisted(() => ({ limit: vi.fn(), channel: vi.fn() }));
vi.mock('../../lib/supabaseClient', () => ({ supabase: {
  from: () => { const b = { select: () => b, eq: () => b, order: () => b, limit }; return b; },
  channel, removeChannel: vi.fn(),
} }));
const plan = (name: string) => ({ portada: { userName: name }, trainingDays: [], globalVariables: [] }) as unknown as PlanData;
const callbacks = { showToast: vi.fn(), refreshProfile: vi.fn() };
const deload: VolumeProposal = { id: 'deload-1', kind: 'deload', reason: 'Descarga por fatiga.', changes: [] };
const planResponse = (config: PeriodizationConfig) => ({
  data: [{ id: 'plan-a', datos_plan: { ...plan('A'), periodizationConfig: config } }], error: null,
});
function syncPlan() {
  window.dispatchEvent(new CustomEvent(PERIODIZATION_SYNCED_EVENT, { detail: 'a' }));
}
beforeEach(() => {
  localStorage.clear(); limit.mockReset();
  channel.mockImplementation(() => { const c = { on: () => c, subscribe: () => c }; return c; });
});
afterEach(cleanup);

describe('Account-owned plan loading', () => {
  it('reuses the startup request for the same account without querying the plan twice', async () => {
    limit.mockResolvedValue({ data: [{ id: 'preloaded', creador_id: 'coach', datos_plan: plan('Ready') }], error: null });
    preloadAthletePlan('preloaded');
    const hook = renderHook(() => useAthletePlan('preloaded', false, callbacks));
    await waitFor(() => expect(hook.result.current.plan?.portada?.userName).toBe('Ready'));
    expect(hook.result.current.planCreatorId).toBe('coach');
    expect(limit).toHaveBeenCalledTimes(1);
  });

  it('tries the normal plan request when the speculative read fails', async () => {
    limit.mockRejectedValueOnce(new Error('Network disconnected'))
      .mockResolvedValueOnce({ data: [{ id: 'recovered', datos_plan: plan('Ready') }], error: null });
    preloadAthletePlan('recovered');
    const hook = renderHook(() => useAthletePlan('recovered', false, callbacks));
    await waitFor(() => expect(hook.result.current.plan?.portada?.userName).toBe('Ready'));
    expect(limit).toHaveBeenCalledTimes(2);
  });

  it('does not apply or persist a late response from the previous account', async () => {
    let finishA!: (value: unknown) => void;
    limit.mockImplementationOnce(() => new Promise(resolve => { finishA = resolve; }))
      .mockResolvedValueOnce({ data: [{ id: 'plan-b', datos_plan: plan('B') }], error: null });
    const hook = renderHook(({ id }) => useAthletePlan(id, true, callbacks), { initialProps: { id: 'a' } });
    hook.rerender({ id: 'b' });
    await waitFor(() => expect(hook.result.current.plan?.portada?.userName).toBe('B'));
    await act(async () => { finishA({ data: [{ id: 'plan-a', datos_plan: plan('A') }], error: null }); });
    expect(hook.result.current.plan?.portada?.userName).toBe('B');
    expect(localStorage.getItem('evolution_plan_owner')).toBe('b');
    expect(JSON.parse(localStorage.getItem('pwa_client_plan')!).portada.userName).toBe('B');
  });
  it('archives an old snapshot when the server confirms there is no active plan', async () => {
    localStorage.setItem('evolution_plan_owner', 'a');
    localStorage.setItem('pwa_client_plan', JSON.stringify(plan('Old')));
    limit.mockResolvedValue({ data: [], error: null });
    const hook = renderHook(() => useAthletePlan('a', true, callbacks));
    await waitFor(() => expect(hook.result.current.loadingPlan).toBe(false));
    expect(hook.result.current.plan).toBeNull();
    expect(localStorage.getItem('pwa_client_plan')).toBeNull();
    expect(localStorage.getItem('evolution:archived-plan:a')).toContain('Old');
  });
  it('recovers the current account snapshot on a network failure', async () => {
    localStorage.setItem('evolution_plan_owner', 'a');
    localStorage.setItem('pwa_client_plan', JSON.stringify(plan('Offline')));
    limit.mockRejectedValue(new Error('offline'));
    const hook = renderHook(() => useAthletePlan('a', true, callbacks));
    await waitFor(() => expect(hook.result.current.loadingPlan).toBe(false));
    expect(hook.result.current.plan?.portada?.userName).toBe('Offline');
  });
  it('never recovers a different account snapshot on a network failure', async () => {
    localStorage.setItem('evolution_plan_owner', 'a');
    localStorage.setItem('pwa_client_plan', JSON.stringify(plan('Private A')));
    limit.mockRejectedValue(new Error('offline'));
    const hook = renderHook(() => useAthletePlan('b', true, callbacks));
    await waitFor(() => expect(hook.result.current.loadingPlan).toBe(false));
    expect(hook.result.current.plan).toBeNull();
  });

  it('avisa que la descarga está pendiente y evita volver a anunciarla por cada sesión', async () => {
    const config = { enabled: true, has_new_updates: true, pending_volume_proposals: [deload] };
    limit.mockResolvedValueOnce(planResponse({ ...config, last_periodization_operation: 'workout-1' }))
      .mockResolvedValueOnce(planResponse({ ...config, last_periodization_operation: 'workout-2' }));
    const hook = renderHook(() => useAthletePlan('a', false, callbacks));
    await waitFor(() => expect(hook.result.current.planNotice).toEqual({
      kind: 'deload', pendingReasons: [deload.reason], reviews: [],
    }));

    act(() => { hook.result.current.dismissPlanNotice(); syncPlan(); });
    await waitFor(() => expect(hook.result.current.plan?.periodizationConfig?.last_periodization_operation).toBe('workout-2'));
    expect(hook.result.current.planNotice).toBeNull();
  });

  it.each(['approve', 'edit', 'keep'] as const)('anuncia la decisión guardada (%s) una sola vez', async decision => {
    const review: DeloadReviewResult = { proposalId: deload.id, reason: deload.reason, decision };
    limit.mockResolvedValueOnce(planResponse({ enabled: true, has_new_updates: true, pending_volume_proposals: [deload] }))
      .mockResolvedValue(planResponse({ enabled: true, has_new_updates: true, last_volume_review: deload.id, last_deload_reviews: [review] }));
    const hook = renderHook(() => useAthletePlan('a', false, callbacks));
    await waitFor(() => expect(hook.result.current.planNotice).toMatchObject({ kind: 'deload', reviews: [] }));

    act(syncPlan);
    await waitFor(() => expect(hook.result.current.planNotice).toEqual({ kind: 'deload', pendingReasons: [], reviews: [review] }));
    act(() => hook.result.current.dismissPlanNotice());
    hook.unmount();
    const reopened = renderHook(() => useAthletePlan('a', false, callbacks));
    await waitFor(() => expect(reopened.result.current.loadingPlan).toBe(false));
    expect(reopened.result.current.planNotice).toBeNull();
  });

  it('conserva el aviso de la decisión si el atleta sale antes de leerlo', async () => {
    const review: DeloadReviewResult = { proposalId: deload.id, reason: deload.reason, decision: 'keep' };
    limit.mockResolvedValue(planResponse({ enabled: true, last_deload_reviews: [review] }));
    const hook = renderHook(() => useAthletePlan('a', false, callbacks));
    await waitFor(() => expect(hook.result.current.planNotice).toMatchObject({ reviews: [review] }));
    hook.unmount();
    const reopened = renderHook(() => useAthletePlan('a', false, callbacks));
    await waitFor(() => expect(reopened.result.current.planNotice).toMatchObject({ reviews: [review] }));
  });
});
