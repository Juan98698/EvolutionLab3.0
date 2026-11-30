// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyPwaUpdateIfReady, registerPwaServiceWorker } from '../pwaRegistration';

describe('automatic PWA updates', () => {
  const originalWorker = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
  const originalOnline = Object.getOwnPropertyDescriptor(navigator, 'onLine');
  const update = vi.fn().mockResolvedValue(undefined);
  const worker = Object.assign(new EventTarget(), {
    register: vi.fn().mockResolvedValue({ active: {}, update }),
    controller: null as object | null,
  });
  let stop: (() => void) | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    worker.controller = null;
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: worker });
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    window.history.replaceState({}, '', '/dashboard');
  });

  afterEach(() => {
    stop?.();
    stop = undefined;
    if (originalWorker) Object.defineProperty(navigator, 'serviceWorker', originalWorker);
    else Reflect.deleteProperty(navigator, 'serviceWorker');
    if (originalOnline) Object.defineProperty(navigator, 'onLine', originalOnline);
    else Reflect.deleteProperty(navigator, 'onLine');
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const changeController = () => {
    worker.controller = {};
    worker.dispatchEvent(new Event('controllerchange'));
  };

  it('revalidates the script and checks again on foreground, reconnect, and the interval', async () => {
    stop = registerPwaServiceWorker();
    await vi.advanceTimersByTimeAsync(0);
    expect(worker.register).toHaveBeenCalledWith('/sw.js', { updateViaCache: 'none' });
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(update).toHaveBeenCalledTimes(4);
  });

  it('ignores first install and applies a new controller once', () => {
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {});
    stop = registerPwaServiceWorker();
    changeController();
    expect(reload).not.toHaveBeenCalled();
    changeController();
    applyPwaUpdateIfReady();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it.each(['/session/active/0', '/trainer/plan/test', '/solo/planner'])(
    'defers reload at %s until the user leaves the editor',
    path => {
      const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {});
      window.history.replaceState({}, '', path);
      worker.controller = {};
      stop = registerPwaServiceWorker();
      changeController();
      expect(reload).not.toHaveBeenCalled();
      window.history.pushState({}, '', '/dashboard');
      applyPwaUpdateIfReady();
      expect(reload).toHaveBeenCalledTimes(1);
    }
  );

  it('retries registration when the app starts offline', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    stop = registerPwaServiceWorker();
    expect(worker.register).not.toHaveBeenCalled();
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    window.dispatchEvent(new Event('online'));
    expect(worker.register).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(0);
  });
});
