// @vitest-environment happy-dom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent, screen } from '@testing-library/react';
import { ExerciseCard } from '../ExerciseCard';
import { WorkoutCard } from '../WorkoutCard';
import { buildWorkoutExercises } from '../../../lib/workoutProgress';
import { Exercise, GlobalVariable, PeriodizationConfig, TrainingDay } from '../../../types/database.types';

describe('ExerciseCard & WorkoutCard Robot Reasoning Tooltip Tests', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  const mockGlobalVariables: GlobalVariable[] = [
    { id: 'series de trabajo', label: 'Series de Trabajo', type: 'number', defaultValue: '3' },
    { id: 'repeticiones', label: 'Repeticiones', type: 'text', defaultValue: '10' },
    { id: 'rir', label: 'RIR', type: 'number', defaultValue: '2' },
    { id: 'descanso', label: 'Descanso', type: 'number', defaultValue: '2' },
    { id: 'peso', label: 'Peso', type: 'text', defaultValue: '0' }
  ];

  const mockVariableDefinitions: Record<string, string> = {
    'peso': 'Carga externa movilizada en cada repetición.',
    'rir': 'Repeticiones en Reserva antes del fallo muscular.'
  };

  const mockPeriodizationConfig: PeriodizationConfig = {
    enabled: true,
    objetivo: 'hipertrofia',
    nivel_atleta: 'intermedio',
    formula_preferida: 'epley',
    redondeo_peso: 2.5,
    marcas_1rm: {
      'sentadilla libre con barra': 80,
      'sentadilla': 80
    }
  };

  it('muestra los valores tal cual, sin escapar dos veces (React ya escapa el texto)', () => {
    const exercise: Exercise = {
      id: 'ex-esc',
      nombre: 'Press banca',
      variables: { 'repeticiones': '8 & 6', 'rir': '>2' },
    };
    const { container } = render(
      <ExerciseCard
        exercise={exercise}
        dayId="day-1"
        globalVariables={mockGlobalVariables}
        variableDefinitions={mockVariableDefinitions}
        isChecked={false}
        onToggleCheck={vi.fn()}
      />
    );
    expect(container.textContent).toContain('8 & 6');
    expect(container.textContent).toContain('>2');
    expect(container.textContent).not.toContain('&amp;');
    expect(container.textContent).not.toContain('&gt;');
  });

  /* ─────────────────────────────────────────────────────────────────────────
   * 1. PRUEBAS A CORTO PLAZO: Interacción Directa con el Robot 🤖
   * ───────────────────────────────────────────────────────────────────────── */
  describe('Corto Plazo: Interacción y Desglose Científico del Robot 🤖', () => {
    it('comparte 82.5 kg entre tarjeta, robot y sesión aunque el plan conserve una pauta anterior de 80 kg', () => {
      const exercise: Exercise = {
        id: 'hammer', nombre: 'Press plano en máquina hammer',
        variables: { 'series de trabajo': '2', repeticiones: '10-12', rir: '1', peso: '🤖 80 kg' },
        progression_notes: '🤖 Peso ajustado a 80 kg según tu 1RM actualizado (112.6 kg). | Buena recuperación y estímulo moderado.',
      };
      const config: PeriodizationConfig = {
        ...mockPeriodizationConfig, marcas_1rm: { 'press plano en máquina hammer': 112.6 },
      };
      const day: TrainingDay = { id: 'upper', name: 'Upper 1', exercises: [exercise] };
      const { container } = render(<ExerciseCard exercise={exercise} dayId={day.id}
        globalVariables={mockGlobalVariables} variableDefinitions={mockVariableDefinitions}
        isChecked={false} onToggleCheck={vi.fn()} periodizationConfig={config} />);
      const robot = screen.getByRole('button', { name: /82\.5 kg/ });
      expect(container.textContent).not.toContain('80 kg');
      expect(container.textContent).toContain('Buena recuperación y estímulo moderado.');
      fireEvent.click(robot);
      const dialog = screen.getByRole('dialog', { name: 'Ajuste Automático de Carga' });
      expect(dialog.textContent).toContain('82.5 kg');
      expect(dialog.textContent).not.toContain('80 kg');
      expect(dialog.textContent).toContain('Buena recuperación y estímulo moderado.');
      const plan = { periodizationConfig: config, globalVariables: mockGlobalVariables };
      expect(buildWorkoutExercises(day, 0, 'kg', plan)[0]).toMatchObject({
        suggestedPeso: '82.5', suggestedReps: 10,
        series: [{ peso: '82.5', reps: 10, done: false }, { peso: '82.5', reps: 10, done: false }],
      });
      expect(buildWorkoutExercises(day, 0, 'lbs', plan)[0].series[0].peso).toBe('181.9');
      expect(exercise.variables.peso).toBe('🤖 80 kg');
    });

    it('respeta la carga guardada cuando el ejercicio se rige por una regla explícita', () => {
      const exercise: Exercise = {
        id: 'bench', nombre: 'Press de banca', progression_type: 'linear',
        variables: { repeticiones: '10', rir: '1', peso: '🤖 80 kg' },
      };
      const config = { ...mockPeriodizationConfig, marcas_1rm: { 'press de banca': 112.6 } };
      render(<ExerciseCard exercise={exercise} dayId="upper" globalVariables={mockGlobalVariables}
        variableDefinitions={mockVariableDefinitions} isChecked={false} onToggleCheck={vi.fn()} periodizationConfig={config} />);
      fireEvent.click(screen.getByRole('button', { name: /80 kg/ }));
      const dialog = screen.getByRole('dialog', { name: 'Sobrecarga Progresiva de Carga' });
      expect(dialog.textContent).toContain('80 kg');
      expect(dialog.textContent).not.toContain('82.5 kg');
      expect(buildWorkoutExercises({ id: 'upper', name: 'Upper 1', exercises: [exercise] }, 0, 'kg', {
        periodizationConfig: config,
      })[0].series[0].peso).toBe('80');
    });
    it('renderiza la variable calibrada con el botón interactivo del robot y badge destacado', () => {
      const exercise: Exercise = {
        id: 'ex-1',
        nombre: 'Sentadilla libre con barra',
        variables: {
          'series de trabajo': '4',
          'repeticiones': '10',
          'rir': '2',
          'descanso': '2',
          'peso': '🤖 47.5 kg'
        },
        progression_notes: 'Buena recuperación y estímulo moderado. Se incrementa +1 serie para avanzar hacia el MAV.'
      };

      render(
        <ExerciseCard
          exercise={exercise}
          dayId="day-1"
          globalVariables={mockGlobalVariables}
          variableDefinitions={mockVariableDefinitions}
          isChecked={false}
          onToggleCheck={vi.fn()}
          periodizationConfig={mockPeriodizationConfig}
        />
      );

      // Debe tener el badge auto-calibrado
      const robotBtn = screen.getByRole('button', { name: /57\.5 kg/ });
      const autoBadge = robotBtn.closest('.var-badge.badge-auto-calibrated');
      expect(autoBadge).toBeTruthy();

      // Debe renderizar el botón del robot con título explicativo mostrando el peso calibrado (57.5 kg, coherente con el modal)
      expect(robotBtn?.textContent).toContain('57.5 kg');
    });

    it('garantiza consistencia absoluta entre la carga mostrada en la tarjeta del plan y el modal de ajuste automático (caso 60 kg vs 87.5 kg reportado)', () => {
      // Simula el caso exacto de la captura: un ejercicio con peso desactualizado en variables ('🤖 60 kg')
      // pero cuyo 1RM registrado (122.5 kg) calcula 87.5 kg con 10 reps y RIR 2
      const config120: PeriodizationConfig = {
        enabled: true,
        objetivo: 'hipertrofia',
        nivel_atleta: 'intermedio',
        formula_preferida: 'epley',
        redondeo_peso: 2.5,
        marcas_1rm: {
          'sentadilla': 122.5
        }
      };

      const exerciseWithStaleWeight: Exercise = {
        id: 'ex-stale-weight',
        nombre: 'Sentadilla',
        variables: {
          'series de trabajo': '3',
          'repeticiones': '10',
          'rir': '2',
          'descanso': '2',
          'peso': '🤖 60 kg' // Antiguo valor sin calibrar
        }
      };

      render(
        <ExerciseCard
          exercise={exerciseWithStaleWeight}
          dayId="day-1"
          globalVariables={mockGlobalVariables}
          variableDefinitions={mockVariableDefinitions}
          isChecked={false}
          onToggleCheck={vi.fn()}
          periodizationConfig={config120}
        />
      );

      // El badge en la tarjeta del plan DEBE mostrar el peso calibrado (87.5 kg), NO el obsoleto 60 kg
      const robotBtn = screen.getByRole('button', { name: /87\.5 kg/ });
      const pesoBadge = robotBtn.closest('.var-badge.badge-auto-calibrated');
      expect(pesoBadge).toBeTruthy();
      expect(pesoBadge?.textContent).toContain('87.5 kg');
      expect(pesoBadge?.textContent).not.toContain('60 kg');

      // Al hacer clic en el botón del robot, el panel DEBE mostrar exactamente 87.5 kg
      fireEvent.click(robotBtn);

      const panel = screen.getByRole('dialog');
      expect(panel).toBeTruthy();
      expect(panel?.textContent).toContain('87.5 kg');
      expect(panel?.textContent).toContain('122.5 kg'); // 1RM base
      expect(panel?.textContent).toContain('Ajuste Automático de Carga');
    });

    it('al hacer clic en el robot 🤖 se despliega el panel con 1RM, fórmula de Epley y pauta del entrenador', () => {
      const exercise: Exercise = {
        id: 'ex-1',
        nombre: 'Sentadilla libre con barra',
        variables: {
          'series de trabajo': '4',
          'repeticiones': '10',
          'rir': '2',
          'descanso': '2',
          'peso': '🤖 47.5 kg'
        },
        progression_notes: 'Buena recuperación y estímulo moderado. Se incrementa +1 serie para avanzar hacia el MAV.'
      };

      render(
        <ExerciseCard
          exercise={exercise}
          dayId="day-1"
          globalVariables={mockGlobalVariables}
          variableDefinitions={mockVariableDefinitions}
          isChecked={false}
          onToggleCheck={vi.fn()}
          periodizationConfig={mockPeriodizationConfig}
        />
      );

      const robotTrigger = screen.getByRole('button', { name: /Ver razonamiento: Ajuste Automático de Carga/ });

      // Antes del clic, el panel no está visible
      expect(screen.queryByRole('dialog')).toBeNull();

      // Clic para abrir
      fireEvent.click(robotTrigger);

      // Ahora el panel debe estar abierto
      const panel = screen.getByRole('dialog');
      expect(panel).toBeTruthy();

      // Verifica los elementos del desglose
      expect(panel?.textContent).toContain('Ajuste Automático de Carga');
      expect(panel?.textContent).toContain('Sentadilla libre con barra');
      expect(panel?.textContent).toContain('¿Por qué este valor?');
      expect(panel?.textContent).toContain('Objetivo de la Sesión');
      expect(panel?.textContent).toContain('57.5 kg'); // Resultado calculado
      expect(panel?.textContent).toContain('Buena recuperación y estímulo moderado'); // Pauta

      // Desplegar el cálculo matemático colapsado
      const mathToggleBtn = screen.getByRole('button', { name: /cálculo matemático/i });
      fireEvent.click(mathToggleBtn);
      expect(panel?.textContent).toContain('80 kg'); // 1RM
      expect(panel?.textContent).toContain('Epley'); // Fórmula

      // Segundo clic en trigger o botón ¡A ENTRENAR! para cerrar
      const actionBtn = screen.getByRole('button', { name: /¡A ENTRENAR!/i });
      fireEvent.click(actionBtn);
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('soporta calibración inteligente en el campo de Repeticiones y muestra explicación clara', () => {
      const exerciseWithReps: Exercise = {
        id: 'ex-reps',
        nombre: 'Press Militar con Mancuernas',
        variables: {
          'repeticiones': '🤖 12',
          'peso': '20 kg'
        },
        progression_notes: 'Reps incrementadas a 12 para acumular volumen antes de subir peso.'
      };

      const { container } = render(
        <ExerciseCard
          exercise={exerciseWithReps}
          dayId="day-1"
          globalVariables={mockGlobalVariables}
          variableDefinitions={mockVariableDefinitions}
          isChecked={false}
          onToggleCheck={vi.fn()}
          periodizationConfig={mockPeriodizationConfig}
        />
      );

      // Debe haber badge auto-calibrado para repeticiones
      const repsBadge = container.querySelector('.var-badge.badge-auto-calibrated');
      expect(repsBadge).toBeTruthy();
      expect(repsBadge?.textContent).toContain('12');

      const trigger = container.querySelector('.reasoning-tooltip-trigger');
      fireEvent.click(trigger!);

      const panel = screen.getByRole('dialog');
      expect(panel).toBeTruthy();
      expect(panel?.textContent).toContain('Ajuste Automático de Repeticiones');
      expect(panel?.textContent).toContain('Press Militar con Mancuernas');
      expect(panel?.textContent).toContain('12');
      expect(panel?.textContent).toContain('Reps incrementadas a 12');
    });

    it('detecta reps_objetivo con rango (ej. 10 con 10-12), muestra "10 (10-12)" y explica la Doble Progresión al atleta', () => {
      const exerciseWithRepsRange: Exercise = {
        id: 'ex-reps-range',
        nombre: 'Press de Banca Plano',
        variables: {
          'series de trabajo': '4',
          'repeticiones': '10-12',
          'reps_objetivo': '🤖 10',
          'rir': '2',
          'descanso': '2',
          'peso': '70 kg'
        }
      };

      const { container } = render(
        <ExerciseCard
          exercise={exerciseWithRepsRange}
          dayId="day-1"
          globalVariables={mockGlobalVariables}
          variableDefinitions={mockVariableDefinitions}
          isChecked={false}
          onToggleCheck={vi.fn()}
          periodizationConfig={mockPeriodizationConfig}
        />
      );

      // El badge de repeticiones debe ser auto-calibrado
      const repsBadges = container.querySelectorAll('.var-badge.badge-auto-calibrated');
      expect(repsBadges.length).toBeGreaterThan(0);

      // Debe mostrar el objetivo y el rango: "10 (10-12)"
      const repsBadge = Array.from(repsBadges).find(b => b.textContent?.includes('Repeticiones'));
      expect(repsBadge).toBeTruthy();
      expect(repsBadge?.textContent).toContain('10 (10-12)');

      // Abrir modal de razonamiento de repeticiones
      const repsTrigger = repsBadge?.querySelector('button[title*="motivo del ajuste"]');
      expect(repsTrigger).toBeTruthy();
      fireEvent.click(repsTrigger!);

      const panel = screen.getByRole('dialog');
      expect(panel).toBeTruthy();
      expect(panel?.textContent).toContain('Ajuste Automático de Repeticiones');
      expect(panel?.textContent).toContain('10 reps');
      expect(panel?.textContent).toContain('Doble Progresión');
      expect(panel?.textContent).toContain('10-12');
    });

    it('notifica al atleta cuando la regla de sobrecarga incrementa las repeticiones objetivo (subir_reps_antes_peso)', () => {
      const exerciseWithVolumeGrowth: Exercise = {
        id: 'ex-growth',
        nombre: 'Remo con Barra',
        variables: {
          'series de trabajo': '3',
          'repeticiones': '12',
          'reps_objetivo': '🤖 13',
          'peso': '60 kg'
        },
        progression_notes: '🎯 Reps objetivo ajustadas a 13 — tu volumen viene creciendo varias sesiones seguidas en este ejercicio. Consolidamos con más reps antes de subir peso.'
      };

      const { container } = render(
        <ExerciseCard
          exercise={exerciseWithVolumeGrowth}
          dayId="day-1"
          globalVariables={mockGlobalVariables}
          variableDefinitions={mockVariableDefinitions}
          isChecked={false}
          onToggleCheck={vi.fn()}
          periodizationConfig={mockPeriodizationConfig}
        />
      );

      const repsBadge = container.querySelector('.var-badge.badge-auto-calibrated');
      expect(repsBadge).toBeTruthy();
      expect(repsBadge?.textContent).toContain('13');

      const repsTrigger = repsBadge?.querySelector('button[title*="motivo del ajuste"]');
      fireEvent.click(repsTrigger!);

      const panel = screen.getByRole('dialog');
      expect(panel).toBeTruthy();
      expect(panel?.textContent).toContain('13 reps');
      expect(panel?.textContent).toContain('tu volumen viene creciendo varias sesiones seguidas');
    });
  });

  /* ─────────────────────────────────────────────────────────────────────────
   * 2. PRUEBAS A MEDIO PLAZO: Fórmulas Dinámicas y Sobrecarga Adaptativa
   * ───────────────────────────────────────────────────────────────────────── */
  describe('Medio Plazo: Fórmulas Configurables y Reglas de Sobrecarga', () => {
    it('muestra la fórmula de Brzycki cuando el entrenador la selecciona como preferida', () => {
      const brzyckiConfig: PeriodizationConfig = {
        ...mockPeriodizationConfig,
        formula_preferida: 'brzycki'
      };

      const exercise: Exercise = {
        id: 'ex-2',
        nombre: 'Sentadilla libre con barra',
        variables: {
          'repeticiones': '8',
          'rir': '2',
          'peso': '🤖 55 kg'
        }
      };

      render(
        <ExerciseCard
          exercise={exercise}
          dayId="day-1"
          globalVariables={mockGlobalVariables}
          variableDefinitions={mockVariableDefinitions}
          isChecked={false}
          onToggleCheck={vi.fn()}
          periodizationConfig={brzyckiConfig}
        />
      );

      fireEvent.click(screen.getByRole('button', { name: /Ver razonamiento: Ajuste Automático de Carga/ }));

      // Abrir acordeón matemático
      const mathToggleBtn = screen.getByRole('button', { name: /cálculo matemático/i });
      fireEvent.click(mathToggleBtn);

      const panel = screen.getByRole('dialog');
      expect(panel).toBeTruthy();
      expect(panel?.textContent).toContain('Brzycki');
    });

    it('proporciona desglose de Sobrecarga Progresiva aun cuando el ejercicio no tenga 1RM directo registrado', () => {
      const exercise: Exercise = {
        id: 'ex-3',
        nombre: 'Elevaciones Laterales con Mancuerna',
        variables: {
          'repeticiones': '12',
          'peso': '🤖 12.5 kg'
        },
        progression_notes: '🤖 Rango completado con RIR 1. Se incrementa peso a 12.5 kg.'
      };

      const { container } = render(
        <ExerciseCard
          exercise={exercise}
          dayId="day-1"
          globalVariables={mockGlobalVariables}
          variableDefinitions={mockVariableDefinitions}
          isChecked={false}
          onToggleCheck={vi.fn()}
          periodizationConfig={mockPeriodizationConfig}
        />
      );

      const trigger = container.querySelector('.reasoning-tooltip-trigger');
      fireEvent.click(trigger!);

      const panel = screen.getByRole('dialog');
      expect(panel).toBeTruthy();
      expect(panel?.textContent).toContain('Sobrecarga Progresiva de Carga');
      expect(panel?.textContent).toContain('12.5 kg');
      expect(panel?.textContent).toContain('Rango completado con RIR 1');
    });
  });

  /* ─────────────────────────────────────────────────────────────────────────
   * 3. PRUEBAS A LARGO PLAZO: Jerarquía de Componentes, Accesibilidad y Robustez
   * ───────────────────────────────────────────────────────────────────────── */
  describe('Largo Plazo: Jerarquía WorkoutCard -> ExerciseList -> ExerciseCard y Accesibilidad', () => {
    it('propaga periodizationConfig desde WorkoutCard hasta el panel del robot del ejercicio', () => {
      const mockDay: TrainingDay = {
        id: 'day-leg-1',
        name: 'Día 1: Pierna Pesada',
        exercises: [
          {
            id: 'ex-leg-1',
            nombre: 'Sentadilla libre con barra',
            variables: {
              'repeticiones': '10',
              'rir': '2',
              'peso': '🤖 47.5 kg'
            }
          }
        ]
      };

      render(
        <WorkoutCard
          day={mockDay}
          globalVariables={mockGlobalVariables}
          variableDefinitions={mockVariableDefinitions}
          checkedExerciseIds={[]}
          onToggleCheck={vi.fn()}
          periodizationConfig={mockPeriodizationConfig}
        />
      );

      // Verificar que el badge del robot existe dentro de WorkoutCard
      const robotBtn = screen.getByRole('button', { name: /57\.5 kg/ });

      // Abrir el panel desde dentro de WorkoutCard
      fireEvent.click(robotBtn);
      expect(screen.queryByRole('dialog')).toBeTruthy();
      expect(screen.queryByRole('dialog')?.textContent).toContain('57.5 kg');
    });

    it('permite abrir y cerrar el panel de razonamiento usando el teclado (Enter y Espacio)', () => {
      const exercise: Exercise = {
        id: 'ex-kbd',
        nombre: 'Sentadilla libre con barra',
        variables: {
          'repeticiones': '10',
          'rir': '2',
          'peso': '🤖 47.5 kg'
        }
      };

      const { container } = render(
        <ExerciseCard
          exercise={exercise}
          dayId="day-1"
          globalVariables={mockGlobalVariables}
          variableDefinitions={mockVariableDefinitions}
          isChecked={false}
          onToggleCheck={vi.fn()}
          periodizationConfig={mockPeriodizationConfig}
        />
      );

      const trigger = container.querySelector('.reasoning-tooltip-trigger') as HTMLElement;
      expect(trigger).toBeTruthy();

      // Enter abre el panel
      fireEvent.keyDown(trigger, { key: 'Enter' });
      expect(screen.queryByRole('dialog')).toBeTruthy();

      // Espacio lo cierra
      fireEvent.keyDown(trigger, { key: ' ' });
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('mantiene el comportamiento estándar para variables normales sin robot y permite abrir la guía teórica (i)', () => {
      const onShowGuideMock = vi.fn();
      const exercise: Exercise = {
        id: 'ex-normal',
        nombre: 'Press Banca',
        variables: {
          'repeticiones': '10',
          'peso': '60 kg'
        }
      };

      const { container } = render(
        <ExerciseCard
          exercise={exercise}
          dayId="day-1"
          globalVariables={mockGlobalVariables}
          variableDefinitions={mockVariableDefinitions}
          isChecked={false}
          onToggleCheck={vi.fn()}
          onShowGuide={onShowGuideMock}
          periodizationConfig={mockPeriodizationConfig}
        />
      );

      // No debe tener badge de robot
      expect(container.querySelector('.badge-auto-calibrated')).toBeNull();
      expect(container.querySelector('.reasoning-tooltip-trigger')).toBeNull();

      // El botón ⓘ debe funcionar abriendo la guía general
      const infoBtn = screen.getByRole('button', { name: /Ver definición de Peso/i });
      fireEvent.click(infoBtn);
      expect(onShowGuideMock).toHaveBeenCalledWith('Peso', 'Carga externa movilizada en cada repetición.');
    });
  });
});
