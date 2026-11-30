// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PlanExerciseNameField } from '../plan-editor/PlanExerciseNameField';

afterEach(cleanup);

it('selecciona una sugerencia al pulsarla y cierra la lista', () => {
  const onChange = vi.fn();
  render(
    <PlanExerciseNameField
      ex={{ id: 'press', nombre: 'banca', variables: {} }}
      dayId="day-1"
      index={0}
      globalCatalog={[
        { id: 'press-bench', nombre: 'Press de banca', grupo_muscular: 'Pecho' },
        { id: 'row', nombre: 'Remo con barra', grupo_muscular: 'Espalda' },
      ]}
      onChange={onChange}
    />,
  );

  fireEvent.focus(screen.getByRole('textbox', { name: 'Nombre del ejercicio 1' }));
  expect(screen.queryByRole('button', { name: /Remo con barra/ })).toBeNull();
  const suggestion = screen.getByRole('button', { name: /Press de banca/ });
  fireEvent.mouseDown(suggestion);
  fireEvent.click(suggestion);
  expect(onChange).toHaveBeenCalledWith('nombre', 'Press de banca');
  expect(screen.queryByRole('button', { name: /Press de banca/ })).toBeNull();
});
