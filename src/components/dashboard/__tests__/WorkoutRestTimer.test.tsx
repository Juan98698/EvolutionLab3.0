// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { WorkoutRestTimer } from '../WorkoutRestTimer';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('uses the saved deadline when resuming and expires once after returning to the app', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-29T12:00:00Z'));
  const dismiss = vi.fn();
  render(<WorkoutRestTimer rest={{ type: 'round', seconds: 90, endsAt: Date.now() + 12_000 }} onDismiss={dismiss} />);
  expect(screen.getByText(/Descanso de ronda: 0:12/)).toBeInTheDocument();

  act(() => {
    vi.setSystemTime(new Date('2026-11-29T12:00:20Z'));
    document.dispatchEvent(new Event('visibilitychange'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(dismiss).toHaveBeenCalledOnce();
});

it('can skip a transition when the assigned duration is at least five seconds', () => {
  const dismiss = vi.fn();
  const view = render(<WorkoutRestTimer rest={{ type: 'transition', seconds: 3, endsAt: Date.now() + 3000 }} onDismiss={dismiss} />);
  expect(screen.queryByRole('button', { name: /Ya estoy listo/ })).toBeNull();
  view.rerender(<WorkoutRestTimer rest={{ type: 'transition', seconds: 6, endsAt: Date.now() + 6000 }} onDismiss={dismiss} />);
  fireEvent.click(screen.getByRole('button', { name: /Ya estoy listo/ }));
  expect(dismiss).toHaveBeenCalledOnce();
});
