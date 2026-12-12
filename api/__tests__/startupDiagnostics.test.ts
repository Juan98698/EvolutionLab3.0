// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import handler from '../startup-diagnostics';
import type { VercelRequest, VercelResponse } from '../_lib/types';

const sample = {
  attempt: '04b2f0a7-4719-4de3-a48d-08fe41e08c46',
  deployment: 'dpl_currentDeployment',
  panel: 'trainer',
  outcome: 'pending',
  elapsedMs: 8001,
  mobile: true,
  standalone: false,
  connection: '4g',
  online: true,
  phases: { 'trainer-module-request': 2300, 'profile-settled': 2800 },
  assets: { document: { startMs: 0, firstByteMs: 1082, encodedBytes: 2700 } },
  longTasks: { count: 2, totalMs: 240, maxMs: 160 },
};

async function call(overrides: Partial<VercelRequest> = {}) {
  const req: VercelRequest = {
    method: 'POST',
    headers: {
      host: 'evolutionlab.fit',
      origin: 'https://evolutionlab.fit',
      'sec-fetch-site': 'same-origin',
      'content-type': 'application/json',
    },
    body: sample,
    query: {},
    ...overrides,
  };
  const res: VercelResponse = {
    status: vi.fn().mockReturnThis(),
    end: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    setHeader: vi.fn().mockReturnThis(),
  };
  await handler(req, res);
  return res;
}

describe('registro de arranque en Vercel', () => {
  beforeEach(() => vi.stubEnv('VITE_SENTRY_DSN', ''));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('registra exclusivamente los campos permitidos', async () => {
    const logger = vi.spyOn(console, 'info').mockImplementation(() => {});
    const data = {
      ...sample,
      email: 'private@example.test',
      phases: { ...sample.phases, authorization: 'token' },
      assets: { document: { ...sample.assets.document, url: 'private-url' }, unapproved: { firstByteMs: 100 } },
    };
    expect((await call({ body: data })).status).toHaveBeenCalledWith(204);
    expect(logger).toHaveBeenCalledOnce();
    expect(JSON.parse(logger.mock.calls[0][0])).toEqual({ event: 'slow_dashboard_startup', ...sample });
  });

  it('rechaza métodos, tamaños, origen y eventos fuera del alcance', async () => {
    const logger = vi.spyOn(console, 'info').mockImplementation(() => {});
    expect((await call({ method: 'GET' })).status).toHaveBeenCalledWith(405);
    expect((await call({ headers: { host: 'evolutionlab.fit', origin: 'https://otro.example' } })).status).toHaveBeenCalledWith(403);
    expect((await call({ body: { ...sample, extra: 'x'.repeat(4096) } })).status).toHaveBeenCalledWith(413);
    expect((await call({ body: { ...sample, elapsedMs: 8000 } })).status).toHaveBeenCalledWith(400);
    expect((await call({ body: { ...sample, panel: 'login' } })).status).toHaveBeenCalledWith(400);
    expect(logger).not.toHaveBeenCalled();
  });

  it('conserva una copia en Sentry sin adjuntar campos fuera del diagnóstico', async () => {
    vi.stubEnv('VITE_SENTRY_DSN', 'https://public@sentry.example.test/123');
    const sender = vi.fn<(url: URL, options: RequestInit) => Promise<{ status: number }>>().mockResolvedValue({ status: 200 });
    vi.stubGlobal('fetch', sender);
    const logger = vi.spyOn(console, 'info').mockImplementation(() => {});
    const data = { ...sample, email: 'private@example.test' };

    expect((await call({ body: data })).status).toHaveBeenCalledWith(204);
    const [url, options] = sender.mock.calls[0];
    const [header, item, event] = String(options.body).trim().split('\n').map(part => JSON.parse(part));
    expect(url.href).toBe('https://sentry.example.test/api/123/envelope/');
    expect(item.type).toBe('event');
    expect(header.event_id).toBe(event.event_id);
    expect(event.extra.startup).toEqual({ event: 'slow_dashboard_startup', ...sample });
    expect(event.user).toBeUndefined();
    expect(String(options.body)).not.toContain('private');
    expect(JSON.parse(logger.mock.calls[1][0])).toMatchObject({ event: 'startup_sentry_delivery', status: 200 });

    sender.mockRejectedValue(new Error('Remote unavailable'));
    expect((await call({ body: data })).status).toHaveBeenCalledWith(204);
    expect(JSON.parse(logger.mock.calls[3][0])).toMatchObject({ event: 'startup_sentry_delivery', status: 'unavailable' });
  });
});
