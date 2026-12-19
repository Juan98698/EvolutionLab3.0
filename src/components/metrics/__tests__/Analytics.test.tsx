// @vitest-environment happy-dom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadAthletePlan } from '../../../lib/athletePlanQuery';
import { readPlanSnapshot } from '../../../lib/planCache';
import { calculate1RM } from '../../../lib/periodizationCalculations';
import { loadAthleteSessions } from '../../../lib/sessions';
import { getWeeklyActivity } from '../../../lib/weeklyActivity';
import type { LocalSesion, PlanData } from '../../../types/database.types';
import { Analytics } from '../Analytics';

vi.mock('../../../context/SupabaseContext', () => ({ useSupabase: () => ({ user: { id: 'analytics-athlete' } }) }));
vi.mock('../../common/AthleteNavbar', () => ({ default: () => null }));
vi.mock('../../../lib/athletePlanQuery', () => ({ loadAthletePlan: vi.fn() }));
vi.mock('../../../lib/planCache', () => ({ readPlanSnapshot: vi.fn() }));
vi.mock('../../../lib/sessions', () => ({
  loadAthleteSessions: vi.fn(),
  readSessionsFromCache: vi.fn(() => []),
}));
vi.mock('react-chartjs-2', () => ({
  Chart: ({ data }: { data: { datasets: { label: string; data: unknown[] }[] } }) => {
    const estimates = data.datasets.find(dataset => dataset.label === '1RM estimado')?.data;
    return estimates ? <output aria-label="Serie 1RM">{JSON.stringify(estimates)}</output> : null;
  },
}));

const plan: PlanData = {
  weekdayMapping: { '1': 0, '3': 0, '5': 0 },
  trainingDays: [{ id: 'a', name: 'Día A', exercises: [{ id: 'e', nombre: 'Sentadilla', variables: {} }] }],
};
const exercise = { nombre: 'Sentadilla', grupo: 'Cuádriceps', rpe: 3, descanso: 60 };

beforeEach(() => {
  const monday = getWeeklyActivity([]).days[0].key;
  const session: LocalSesion = {
    id: 'session', fecha: monday, notas_sesion: '',
    ejercicios: [
      { ...exercise, id_ej: 1, peso: 100, repsArray: [37, 5] },
      { ...exercise, id_ej: 2, peso: null, repsArray: [10] },
    ],
  };
  vi.mocked(loadAthleteSessions).mockResolvedValue([session]);
  vi.mocked(loadAthletePlan).mockResolvedValue({
    data: [{ datos_plan: plan }], error: null, success: true, status: 200, statusText: 'OK', count: null,
  });
  vi.mocked(readPlanSnapshot).mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('shows the active plan target and the shared 1RM estimate for high repetitions', async () => {
  render(<Analytics />);

  const progress = await screen.findByRole('progressbar', { name: 'Sesiones completadas frente a planificadas' });
  expect(progress).toHaveAttribute('value', '1');
  expect(progress).toHaveAttribute('max', '3');
  expect(within(screen.getByRole('region', { name: 'Adherencia semanal' })).getByText('33%')).toBeInTheDocument();
  expect(await screen.findByLabelText('Serie 1RM')).toHaveTextContent(JSON.stringify([calculate1RM(100, 37), null]));
});

it('keeps an empty current schedule instead of restoring a stale cached plan', async () => {
  vi.mocked(readPlanSnapshot).mockReturnValue(plan);
  vi.mocked(loadAthletePlan).mockResolvedValue({ data: [], error: null, success: true, status: 200, statusText: 'OK', count: null });

  render(<Analytics />);

  expect(await screen.findByText('Sin sesiones planificadas esta semana.')).toBeInTheDocument();
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  expect(readPlanSnapshot).not.toHaveBeenCalled();
});

it('compares against the owner-bound cached plan if the remote request fails', async () => {
  vi.mocked(loadAthletePlan).mockRejectedValue(new Error('Fuera de línea'));
  vi.mocked(readPlanSnapshot).mockReturnValue(plan);

  render(<Analytics />);

  expect(await screen.findByRole('progressbar')).toHaveAttribute('max', '3');
  expect(readPlanSnapshot).toHaveBeenCalledWith('analytics-athlete');
});

it('displays exercise history while the active plan is still loading', async () => {
  vi.mocked(loadAthletePlan).mockReturnValue(new Promise(() => {}));

  render(<Analytics />);

  expect(await screen.findByLabelText('Serie 1RM')).toBeInTheDocument();
  expect(screen.getByText('Cargando la actividad semanal…')).toBeInTheDocument();
});
