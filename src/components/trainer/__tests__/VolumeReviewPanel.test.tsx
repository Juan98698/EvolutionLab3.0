// @vitest-environment happy-dom
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { VolumeProposal } from '../../../types/database.types';
import { VolumeReviewPanel } from '../VolumeReviewPanel';

it('muestra el motivo, distingue el día y entrega las tres decisiones del entrenador', () => {
  const proposal: VolumeProposal = {
    id: 'proposal-1', kind: 'deload', week: 4, reason: 'Descarga programada al cerrar el bloque.',
    changes: [{
      dayIndex: 0, exerciseIndex: 0, dayName: 'Piernas', exerciseName: 'Sentadilla',
      fromSets: '4', fromVariables: { 'series de trabajo': '4', rir: '2' },
      variables: { 'series de trabajo': '2', rir: '4' },
    }],
  };
  const review = vi.fn();
  render(<VolumeReviewPanel proposals={[proposal]} onReview={review} />);
  expect(screen.getByText('Descarga programada al cerrar el bloque.')).toBeTruthy();
  expect(screen.getByText(/Piernas/)).toBeTruthy();
  expect(screen.getByText('4 → 2 series de trabajo')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Aprobar' }));
  expect(review).toHaveBeenCalledWith('proposal-1', { type: 'approve' });
  fireEvent.click(screen.getByRole('button', { name: 'Mantener' }));
  expect(review).toHaveBeenCalledWith('proposal-1', { type: 'keep' });
  fireEvent.click(screen.getByRole('button', { name: 'Editar series' }));
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Series para Sentadilla' }), { target: { value: '3' } });
  fireEvent.click(screen.getByRole('button', { name: 'Aplicar edición' }));
  expect(review).toHaveBeenCalledWith('proposal-1', { type: 'edit', sets: [3] });
});
