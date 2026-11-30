// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PeriodizationConfig, PlanData } from '../../../types/database.types';
import AthletePeriodizationDialog from '../AthletePeriodizationDialog';

const { from, persistPlanSnapshot } = vi.hoisted(() => ({
  from: vi.fn(),
  persistPlanSnapshot: vi.fn(),
}));

vi.mock('../../../lib/supabaseClient', () => ({ supabase: { from } }));
vi.mock('../../../lib/planCache', () => ({ persistPlanSnapshot }));
vi.mock('../InitialPeriodizationEvaluation', () => ({
  InitialPeriodizationEvaluation: ({ onSave, onCancel }: { onSave: (config: PeriodizationConfig) => void; onCancel: () => void }) => (
    <>
      <button onClick={() => onSave(config)}>Guardar diagnóstico</button>
      <button onClick={onCancel}>Cancelar</button>
    </>
  ),
}));

const config: PeriodizationConfig = {
  enabled: true,
  fecha_evaluacion: '2026-06-01',
  marcas_1rm: { 'Press de banca': 100 },
  formula_preferida: 'epley',
  redondeo_peso: 2.5,
};
const plan: PlanData = { portada: { userName: 'Atleta' }, trainingDays: [] };

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('AthletePeriodizationDialog', () => {
  it('persists the active athlete plan and updates the local snapshot after Supabase confirms the write', async () => {
    const active = vi.fn().mockResolvedValue({ error: null });
    const athlete = vi.fn().mockReturnValue({ eq: active });
    const update = vi.fn().mockReturnValue({ eq: athlete });
    from.mockReturnValue({ update });
    const onSaved = vi.fn();
    const showToast = vi.fn();
    render(<AthletePeriodizationDialog plan={plan} athleteId="athlete-1" onSaved={onSaved} onCancel={vi.fn()} showToast={showToast} />);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar diagnóstico' }));

    const updated = { ...plan, periodizationConfig: config };
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(updated));
    expect(from).toHaveBeenCalledWith('planes');
    expect(update).toHaveBeenCalledWith({ datos_plan: updated });
    expect(athlete).toHaveBeenCalledWith('cliente_id', 'athlete-1');
    expect(active).toHaveBeenCalledWith('activo', true);
    expect(persistPlanSnapshot).toHaveBeenCalledWith(updated, 'athlete-1');
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining('guardado'), 'success');
  });

  it('leaves the local plan untouched after a failed write', async () => {
    const active = vi.fn().mockResolvedValue({ error: { message: 'sin conexión' } });
    from.mockReturnValue({ update: () => ({ eq: () => ({ eq: active }) }) });
    const onSaved = vi.fn();
    const onCancel = vi.fn();
    const showToast = vi.fn();
    render(<AthletePeriodizationDialog plan={plan} athleteId="athlete-1" onSaved={onSaved} onCancel={onCancel} showToast={showToast} />);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar diagnóstico' }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.stringContaining('sin conexión'), 'error'));
    expect(onSaved).not.toHaveBeenCalled();
    expect(persistPlanSnapshot).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onCancel).toHaveBeenCalledOnce();
  });
});
