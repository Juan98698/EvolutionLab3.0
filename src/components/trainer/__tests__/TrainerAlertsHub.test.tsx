// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_RULES } from '../../../lib/rules';
import { TrainerAlertsHub } from '../TrainerAlertsHub';

const { fetchData } = vi.hoisted(() => ({ fetchData: vi.fn<typeof fetch>() }));
vi.mock('../../../lib/supabaseClient', async () => {
  const { createClient } = await import('@supabase/supabase-js');
  return { supabase: createClient('https://trainer-alerts.example.test', 'test-key', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: fetchData },
  }) };
});
vi.mock('../../../context/SupabaseContext', () => ({ useSupabase: () => ({ user: { id: 'trainer' } }) }));

afterEach(() => {
  cleanup();
  fetchData.mockReset();
  vi.useRealTimers();
});

function exercise(id: string, date: string, createdAt: string, name = 'Press histórico') {
  return { id, created_at: createdAt, nombre_ejercicio: name, sesiones_historial: { fecha: date },
    peso: 80, rpe_rir: 2, series_reps: [8, 8], descanso: 90, volumen: 1280, rm_estimado: 100, grupo_muscular: 'Pecho' };
}

describe('TrainerAlertsHub', () => {
  it('muestra la última fecha y la inactividad con un historial que supera la ventana de ejercicios y una página del API', async () => {
    vi.setSystemTime(new Date(2026, 10, 30, 18, 30));
    const sessions = new Map<string, string[]>([
      ['active', [...Array(201).fill('2026-10-01'), '2026-11-29', '2026-11-29']],
      ['empty-details', ['2026-11-30']],
      ['inactive', [...Array(204).fill('2026-10-01'), '2026-11-20']],
      ['no-sessions', []],
    ]);
    const exerciseHistory = [
      ...Array.from({ length: 1_020 }, (_, index) => exercise(`old-${index}`, '2026-10-01', '2026-11-30T18:00:00.000Z')),
      exercise('latest-exercise', '2026-11-29', '2026-11-29T16:00:00.000Z', 'Press de la última sesión'),
    ];
    const inactiveHistory = [
      ...Array.from({ length: 204 }, (_, index) => exercise(`inactive-old-${index}`, '2026-10-01', '2026-11-29T18:00:00.000Z')),
      exercise('inactive-latest', '2026-11-20', '2026-11-20T16:00:00.000Z'),
    ];
    const names = new Map([
      ['active', 'Atleta actualizado'], ['empty-details', 'Atleta sin ejercicios en su sesión'],
      ['inactive', 'Atleta inactivo'], ['no-sessions', 'Atleta nuevo'],
    ]);
    fetchData.mockImplementation(async input => {
      const { pathname, searchParams } = new URL(String(input));
      if (pathname.endsWith('/profiles')) {
        expect(searchParams.get('entrenador_id')).toBe('eq.trainer');
        expect(searchParams.get('select')).toContain('session_totals:sesiones_historial(count)');
        expect(searchParams.get('latest_session.order')).toBe('fecha.desc');
        expect(searchParams.get('latest_session.limit')).toBe('1');
        return Response.json([...sessions].map(([id, dates]) => ({
          id, nombre: names.get(id), session_totals: [{ count: dates.length }],
          latest_session: dates.length ? [{ fecha: dates.slice().sort().at(-1) }] : [],
        })));
      }
      if (pathname.endsWith('/sesiones_ejercicios')) {
        expect(searchParams.get('order')).toBe('sesiones_historial(fecha).desc,created_at.desc.nullslast,id.desc');
        const limit = Number(searchParams.get('limit'));
        expect(limit).toBe(200);
        const athlete = searchParams.get('sesiones_historial.cliente_id');
        const history = athlete === 'eq.active' ? exerciseHistory : athlete === 'eq.inactive' ? inactiveHistory : [];
        const recent = [...history].sort((a, b) =>
          b.sesiones_historial.fecha.localeCompare(a.sesiones_historial.fecha) || b.created_at.localeCompare(a.created_at),
        );
        return Response.json(recent.slice(0, Math.min(limit, 1_000)));
      }
      if (pathname.endsWith('/planes')) {
        const trackerRules = DEFAULT_RULES.map(rule => ({ ...rule, activa: rule.id === 'primer_sesion' }));
        return Response.json([{ cliente_id: 'active', datos_plan: { trackerRules } }]);
      }
      return Response.json([]);
    });

    render(<TrainerAlertsHub visible onClose={vi.fn()} onOpenAthlete={vi.fn()} onOpenExercise={vi.fn()} />);
    const updated = await screen.findByText(/203 sesiones · Hace 1d · Última sesión/);
    expect(updated.querySelector('time')?.dateTime).toBe('2026-11-29');
    const today = screen.getByText(/1 sesión · Activo hoy · Última sesión/);
    expect(today.querySelector('time')?.dateTime).toBe('2026-11-30');
    expect(screen.getByText('Press de la última sesión', { exact: true })).toBeTruthy();
    expect(screen.getByText('Sin sesiones registradas')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Inactivos' }));
    expect(screen.queryByText('Atleta actualizado')).toBeNull();
    expect(screen.queryByText('Atleta sin ejercicios en su sesión')).toBeNull();
    expect(screen.getByText('Atleta nuevo')).toBeTruthy();
    const inactiveSummary = screen.getByText(/205 sesiones · Hace 10d · Última sesión/);
    expect(inactiveSummary.querySelector('time')?.dateTime).toBe('2026-11-20');
  });
});
