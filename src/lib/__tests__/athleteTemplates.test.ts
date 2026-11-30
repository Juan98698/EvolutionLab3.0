// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  cloneTemplateDays,
  getAthleteTemplates,
  saveAthleteTemplate,
  deleteAthleteTemplate,
  convertLocalDaysToTrainingDays,
  convertTrainingDaysToLocalDays,
  LocalDay
} from '../athleteTemplates';

describe('AthleteTemplates Module (Independent Athlete Local Persistence)', () => {
  const athleteId = 'ath_user_123';

  beforeEach(() => {
    localStorage.clear();
  });

  const sampleDays: LocalDay[] = [
    {
      id: 'day_1',
      name: 'Día 1: Pecho & Tríceps',
      exercises: [
        { id: 'ex_1', nombre: 'Press de Banca Plano', grupoMuscular: 'Pecho', variables: { series: '3', reps: '10' } }
      ]
    }
  ];

  it('preserves order, linked rounds and rests when a saved template is reopened', () => {
    const days = convertTrainingDaysToLocalDays([{
      id: 'original-day',
      name: 'Torso',
      exercises: [
        { id: 'press', nombre: 'Press', variables: { peso: '82.5' }, block_id: 'pair', block_rest: 90, transition_rest: 15 },
        { id: 'row', nombre: 'Remo', variables: { repeticiones: '9' }, block_id: 'pair', block_rest: 90, transition_rest: 0 },
      ],
    }]);
    saveAthleteTemplate({ athlete_id: athleteId, nombre: 'Superserie', days });

    const [reopened] = convertLocalDaysToTrainingDays(cloneTemplateDays(getAthleteTemplates(athleteId)[0].days));
    expect(reopened.id).not.toBe('original-day');
    const [press, row] = reopened.exercises;
    expect(press).toMatchObject({ nombre: 'Press', variables: { peso: '82.5' }, block_rest: 90, transition_rest: 15 });
    expect(row).toMatchObject({ nombre: 'Remo', variables: { repeticiones: '9' }, block_rest: 90, transition_rest: 0 });
    expect(press.id).not.toBe('press');
    expect(press.block_id).toBeTruthy();
    expect(press.block_id).not.toBe('pair');
    expect(row.block_id).toBe(press.block_id);
  });

  it('saves and reads personal athlete templates from localStorage', () => {
    expect(getAthleteTemplates(athleteId)).toEqual([]);

    const saved = saveAthleteTemplate({
      athlete_id: athleteId,
      nombre: 'Mi Rutina de Volumen 4 Días',
      descripcion: 'Enfoque en pectorales',
      days: sampleDays
    });

    expect(saved).not.toBeNull();
    if (!saved) return;
    expect(saved.id).toBeDefined();
    expect(saved.nombre).toBe('Mi Rutina de Volumen 4 Días');
    expect(saved.days.length).toBe(1);

    const list = getAthleteTemplates(athleteId);
    expect(list.length).toBe(1);
    expect(list[0].id).toBe(saved.id);
  });

  it('returns null (not a false success) if localStorage.setItem genuinely fails', () => {
    const spy = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });

    const saved = saveAthleteTemplate({
      athlete_id: athleteId,
      nombre: 'Rutina que no debería persistir',
      days: sampleDays
    });

    expect(saved).toBeNull();
    expect(getAthleteTemplates(athleteId)).toEqual([]);

    spy.mockRestore();
  });

  it('deletes an athlete template correctly', () => {
    const saved = saveAthleteTemplate({
      athlete_id: athleteId,
      nombre: 'Rutina a Eliminar',
      days: sampleDays
    });

    expect(saved).not.toBeNull();
    if (!saved) return;
    expect(getAthleteTemplates(athleteId).length).toBe(1);

    const success = deleteAthleteTemplate(athleteId, saved.id);
    expect(success).toBe(true);
    expect(getAthleteTemplates(athleteId)).toEqual([]);
  });

  it('converts LocalDay[] to TrainingDay[] and vice versa seamlessly', () => {
    const trainingDays = convertLocalDaysToTrainingDays(sampleDays);
    expect(trainingDays.length).toBe(1);
    expect(trainingDays[0].name).toBe('Día 1: Pecho & Tríceps');
    expect(trainingDays[0].exercises[0].nombre).toBe('Press de Banca Plano');
    expect(trainingDays[0].exercises[0].grupo_muscular).toBe('Pecho');

    const backToLocal = convertTrainingDaysToLocalDays(trainingDays);
    expect(backToLocal.length).toBe(1);
    expect(backToLocal[0].name).toBe('Día 1: Pecho & Tríceps');
    expect(backToLocal[0].exercises[0].nombre).toBe('Press de Banca Plano');
  });
});
