import { describe, expect, it } from 'vitest';
import { buildAuditProgression, type AuditSession } from '../auditProgression';

function session(id: string, client: string, exercise: string, weight: number, reps: string | number[], date: string): AuditSession {
  return {
    id,
    cliente_id: client,
    fecha: date,
    notas_generales: 'Nota de la sesión',
    sesiones_ejercicios: [{
      id: `exercise-${id}`,
      sesion_id: id,
      nombre_ejercicio: exercise,
      peso: weight,
      series_reps: reps,
      rpe_rir: 2,
      descanso: 90,
      volumen: null,
      rm_estimado: null,
    }],
  };
}

describe('buildAuditProgression', () => {
  it('compares matching exercises within each athlete and returns the newest rows first', () => {
    const sessions = [
      session('4', 'first', 'Press', 90, [8, 8], '2026-06-04'),
      session('3', 'first', ' PRESS ', 100, [10, 10], '2026-06-03'),
      session('2', 'second', 'Press', 200, [10, 10], '2026-06-02'),
      session('1', 'first', 'Press', 80, '10 - 10', '2026-06-01'),
    ];
    const rows = buildAuditProgression(sessions);
    expect(rows.map(({ id_sesion, volumen, deltaType, deltaHtml }) => [id_sesion, volumen, deltaType, deltaHtml])).toEqual([
      ['4', 1440, 'dn', '▼ 28.0%'],
      ['3', 2000, 'up', '▲ 25.0%'],
      ['2', 4000, 'eq', '—'],
      ['1', 1600, 'eq', '—'],
    ]);
    expect(rows[3]).toMatchObject({ repsStr: '10, 10', series: 2, notas: 'Nota de la sesión' });
    expect(sessions.map(({ id }) => id)).toEqual(['4', '3', '2', '1']);
  });

  it('uses legacy repetitions, skips blank exercise names and preserves the zero-delta display', () => {
    const rows = buildAuditProgression([
      session('3', 'first', 'Remo', 100, [8, 8], '2026-06-03'),
      session('2', 'first', '   ', 100, [8, 8], '2026-06-02'),
      session('1', 'first', 'Remo', 100, '8 - vacío - 8', '2026-06-01'),
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ deltaType: 'eq', deltaHtml: '= 0%', volumen: 1600 });
    expect(rows[1]).toMatchObject({ series: 2, repsStr: '8, 8' });
  });
});
