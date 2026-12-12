// @vitest-environment node
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const bootGuard = readFileSync(new URL('../../../public/boot-guard.js', import.meta.url), 'utf8');
const attempt = '04b2f0a7-4719-4de3-a48d-08fe41e08c46';

function open(pathname: string, cachedRole?: string) {
  const origin = 'https://evolutionlab.fit';
  const location = { origin, pathname };
  const navigator = { onLine: true, userAgent: 'Mobile', connection: { effectiveType: '3g' } };
  const document = Object.assign(new EventTarget(), {
    hidden: false,
    querySelector: () => ({ content: 'dpl_currentDeployment' }),
  });
  const entries = {
    mark: [] as Array<{ name: string; startTime: number }>,
    navigation: [{ startTime: 0, requestStart: 50, responseStart: 1000, responseEnd: 1300, encodedBodySize: 2400 }],
    resource: [{
      name: origin + '/assets/index-123.js?private=not-sent',
      startTime: 2000, requestStart: 2100, responseStart: 2400, responseEnd: 3950, encodedBodySize: 22500,
    }],
  };
  const performance = {
    now: Date.now,
    mark: (name: string) => entries.mark.push({ name, startTime: Date.now() }),
    getEntriesByType: (type: keyof typeof entries) => entries[type],
    getEntriesByName: (name: string) => entries.mark.filter(entry => entry.name === name),
  };
  const fetch = vi.fn<(path: string, options: RequestInit) => Promise<{ status: number }>>().mockResolvedValue({ status: 204 });
  const window = Object.assign(new EventTarget(), {
    fetch, location, performance, setTimeout, clearTimeout,
    setInterval: vi.fn(),
    matchMedia: () => ({ matches: false }),
    crypto: { randomUUID: () => attempt },
  });
  const localStorage = { getItem: () => cachedRole ? JSON.stringify({ rol: cachedRole, id: 'private-user-id' }) : null };
  runInNewContext(bootGuard, { window, document, location, navigator, localStorage, URL, Date });
  return {
    document, fetch, navigator, window,
    reportAt: (index: number) => JSON.parse(fetch.mock.calls[index][1].body as string),
    mark: (phase: string) => performance.mark('evolution:startup:' + phase),
    ready: (screen: 'trainer' | 'athlete' | 'login') => {
      performance.mark('evolution:startup:' + screen + '-ready');
      window.dispatchEvent(new Event('evolution:startup:ready'));
    },
  };
}

describe('diagnóstico de arranque desde el HTML', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
  });
  afterEach(() => vi.useRealTimers());

  it('registra al entrenador al superar 8 s aunque no cargue el bundle principal', async () => {
    vi.setSystemTime(1800); // El tiempo del documento ya cuenta al ejecutarse el guard.
    const tab = open('/', 'entrenador');
    await vi.advanceTimersByTimeAsync(6200);
    expect(tab.fetch).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(tab.fetch).toHaveBeenCalledTimes(1);
    expect(tab.fetch).toHaveBeenCalledWith('/api/startup-diagnostics',
      expect.objectContaining({ method: 'POST', keepalive: true, credentials: 'omit' }));
    expect(tab.reportAt(0)).toMatchObject({
      panel: 'trainer', outcome: 'pending', elapsedMs: 8001, phases: { html: 1800 },
      assets: { main: { requestMs: 2100, firstByteMs: 2400, endMs: 3950 } },
    });
    const data = JSON.stringify(tab.reportAt(0));
    expect(tab.reportAt(0).phases.main).toBeUndefined();
    expect(data).not.toContain('private');
    await vi.advanceTimersByTimeAsync(15000);
    expect(tab.fetch).toHaveBeenCalledTimes(1);
  });

  it('correlaciona la espera del panel del atleta con su apertura tardía', async () => {
    const tab = open('/dashboard');
    tab.mark('main');
    await vi.advanceTimersByTimeAsync(1800);
    tab.mark('athlete-module-request');
    await vi.advanceTimersByTimeAsync(9000);
    tab.mark('athlete-module');
    tab.ready('athlete');
    expect(tab.reportAt(0)).toMatchObject({ panel: 'athlete', attempt, outcome: 'pending' });
    expect(tab.reportAt(0).phases['athlete-module']).toBeUndefined();
    expect(tab.reportAt(1)).toMatchObject({
      panel: 'athlete', attempt, outcome: 'ready', elapsedMs: 10800,
      phases: { 'athlete-module-request': 1800, 'athlete-module': 10800, 'athlete-ready': 10800 },
    });
  });

  it('no registra una pantalla lista a los 8 s ni una visita a inicio de sesión', async () => {
    const fast = open('/trainer');
    const login = open('/login');
    const anonymous = open('/');
    await vi.advanceTimersByTimeAsync(8000);
    fast.ready('trainer');
    await vi.advanceTimersByTimeAsync(4500);
    expect(fast.fetch).not.toHaveBeenCalled();
    expect(login.fetch).not.toHaveBeenCalled();
    expect(anonymous.fetch).not.toHaveBeenCalled();
  });

  it('envía al recuperar conexión y descarta tiempos de una pestaña que se ocultó temprano', async () => {
    const offline = open('/trainer');
    const hidden = open('/dashboard');
    offline.navigator.onLine = false;
    hidden.document.hidden = true;
    hidden.document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(8500);
    expect(offline.fetch).not.toHaveBeenCalled();
    offline.navigator.onLine = true;
    offline.window.dispatchEvent(new Event('online'));
    expect(offline.reportAt(0)).toMatchObject({ panel: 'trainer', outcome: 'pending', online: false });
    expect(hidden.fetch).not.toHaveBeenCalled();
  });
});
