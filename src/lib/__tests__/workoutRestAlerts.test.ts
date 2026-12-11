// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { playRestTimerEndAlert, playRestTimerStartAlert, prepareRestAudio } from '../workoutRestAlerts';

afterEach(() => vi.unstubAllGlobals());

it('prepares audio once and reuses it for the transition and round-end tones', () => {
  const tone = { type: '', frequency: { setValueAtTime: vi.fn() }, connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
  const gain = { gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn() };
  const audio = {
    state: 'suspended', currentTime: 0, destination: {},
    createOscillator: vi.fn(() => tone), createGain: vi.fn(() => gain),
    resume: vi.fn(async () => { audio.state = 'running'; }),
  };
  const constructor = vi.fn(function () { return audio; });
  vi.stubGlobal('AudioContext', constructor);

  prepareRestAudio();
  expect(tone.start).not.toHaveBeenCalled();
  playRestTimerStartAlert('transition');
  playRestTimerStartAlert('transition');
  playRestTimerEndAlert('round');

  expect(constructor).toHaveBeenCalledOnce();
  expect(audio.resume).toHaveBeenCalledOnce();
  expect(tone.start).toHaveBeenCalledTimes(6);
});
