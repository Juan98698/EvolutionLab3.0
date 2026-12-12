// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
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

function call(overrides: Partial<VercelRequest> = {}) {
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
  handler(req, res);
  return res;
}

describe('registro de arranque en Vercel', () => {
  afterEach(() => vi.restoreAllMocks());

  it('registra exclusivamente los campos permitidos', () => {
    const logger = vi.spyOn(console, 'info').mockImplementation(() => {});
    const data = {
      ...sample,
      email: 'private@example.test',
      phases: { ...sample.phases, authorization: 'token' },
      assets: { document: { ...sample.assets.document, url: 'private-url' }, unapproved: { firstByteMs: 100 } },
    };
    expect(call({ body: data }).status).toHaveBeenCalledWith(204);
    expect(logger).toHaveBeenCalledOnce();
    expect(JSON.parse(logger.mock.calls[0][0])).toEqual({ event: 'slow_dashboard_startup', ...sample });
  });

  it('rechaza métodos, tamaños, origen y eventos fuera del alcance', () => {
    const logger = vi.spyOn(console, 'info').mockImplementation(() => {});
    expect(call({ method: 'GET' }).status).toHaveBeenCalledWith(405);
    expect(call({ headers: { host: 'evolutionlab.fit', origin: 'https://otro.example' } }).status).toHaveBeenCalledWith(403);
    expect(call({ body: { ...sample, extra: 'x'.repeat(4096) } }).status).toHaveBeenCalledWith(413);
    expect(call({ body: { ...sample, elapsedMs: 8000 } }).status).toHaveBeenCalledWith(400);
    expect(call({ body: { ...sample, panel: 'login' } }).status).toHaveBeenCalledWith(400);
    expect(logger).not.toHaveBeenCalled();
  });
});
