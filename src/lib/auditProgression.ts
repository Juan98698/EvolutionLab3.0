import type { SesionEjercicio, SesionHistorial } from '../types/database.types';

export interface AuditExercise extends Omit<SesionEjercicio, 'series_reps'> {
  series_reps?: (number | string)[] | string | null;
  notas_ej?: string | null;
}

export interface AuditSession extends SesionHistorial {
  profiles?: { nombre?: string | null } | null;
  sesiones_ejercicios?: AuditExercise[] | null;
}

export interface AuditProgressionRow {
  id_sesion: string;
  id_ej: string;
  cliente_id: string;
  atleta: string;
  fecha: string;
  ejercicio: string;
  grupo: string;
  series: number;
  repsStr: string;
  peso: number;
  rpe: number | null;
  descanso: number;
  volumen: number;
  rm: number;
  notas: string;
  deltaHtml: string;
  deltaType: 'up' | 'dn' | 'eq';
}

function parseRepetitions(value: AuditExercise['series_reps']): number[] {
  if (Array.isArray(value)) return value.map(rep => Number.parseInt(String(rep), 10) || 0);
  if (typeof value === 'string') return value.split('-').map(rep => Number.parseInt(rep, 10)).filter(Number.isFinite);
  return [];
}

export function buildAuditProgression(sessionsNewestFirst: AuditSession[]): AuditProgressionRow[] {
  const rows: AuditProgressionRow[] = [];
  const priorVolumes = new Map<string, Map<string, number>>();

  for (const session of [...sessionsNewestFirst].reverse()) {
    if (!session.cliente_id) continue;
    const athlete = session.profiles?.nombre || 'Atleta desconocido';
    let volumeByExercise = priorVolumes.get(session.cliente_id);
    if (!volumeByExercise) {
      volumeByExercise = new Map();
      priorVolumes.set(session.cliente_id, volumeByExercise);
    }

    for (const entry of session.sesiones_ejercicios || []) {
      const exercise = entry.nombre_ejercicio?.trim();
      if (!exercise) continue;
      const key = exercise.toLowerCase();
      const weight = Number.parseFloat(String(entry.peso)) || 0;
      const reps = parseRepetitions(entry.series_reps);
      const volume = weight * reps.reduce((total, count) => total + count, 0);
      const priorVolume = volumeByExercise.get(key) ?? 0;
      volumeByExercise.set(key, volume);

      const percentage = priorVolume > 0 ? ((volume - priorVolume) / priorVolume) * 100 : null;
      const deltaType = percentage !== null && percentage > 0.05 ? 'up' :
        percentage !== null && percentage < -0.05 ? 'dn' : 'eq';
      const deltaHtml = percentage === null ? '—' : deltaType === 'eq' ? '= 0%' :
        `${deltaType === 'up' ? '▲' : '▼'} ${Math.abs(percentage).toFixed(1)}%`;

      let rm = 0;
      if (reps.length > 0) {
        const maxReps = Math.max(...reps);
        const epley = weight * (1 + maxReps / 30);
        const brzycki = weight / (1.0278 - 0.0278 * maxReps);
        rm = (epley + brzycki) / 2;
      }

      rows.push({
        id_sesion: session.id,
        id_ej: entry.id,
        cliente_id: session.cliente_id,
        atleta: athlete,
        fecha: session.fecha || '',
        ejercicio: exercise,
        grupo: entry.grupo_muscular || 'General',
        series: reps.length,
        repsStr: reps.join(', '),
        peso: weight,
        rpe: entry.rpe_rir,
        descanso: entry.descanso,
        volumen: volume,
        rm,
        notas: entry.notas_ej || session.notas_generales || '',
        deltaHtml,
        deltaType,
      });
    }
  }

  return rows.reverse();
}
