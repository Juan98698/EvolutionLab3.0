// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import handler from '../food-label';
import type { VercelRequest, VercelResponse } from '../_lib/types';

vi.mock('../_lib/verifyAuth', () => ({
  verifyAuth: async (req: VercelRequest) => req.headers.authorization
    ? { user: { id: 'trainer' } } : { error: 'Acceso no autorizado.', status: 401 },
  isAuthError: (result: object) => 'error' in result,
}));

const original = '/9j/AAAA';
const adjusted = '/9j/BBBB';
const serving = { cantidad: '30', unidad: 'g' };
const per100 = { base: '100', cantidad: '100', unidad: 'g', calorias: '42', proteina: '8,8', carbohidratos: '2', grasa: '0' };
const perServing = { base: 'porcion', ...serving, calorias: '13', proteina: '2,6', carbohidratos: '0,6', grasa: '0' };

function answer(...columnas: unknown[]) {
  return Response.json({ status: 'completed', steps: [{ type: 'model_output', content: [{
    type: 'text', text: JSON.stringify({ porcion: serving, columnas, formato_especial: false }),
  }] }] });
}

async function post(authorized = true, body = { image: original, secondView: adjusted }) {
  const response: VercelResponse = {
    setHeader: vi.fn(), status: vi.fn(() => response), json: vi.fn(() => response), end: vi.fn(),
  };
  await handler({ method: 'POST', body, query: {}, headers: authorized ? { authorization: 'Bearer token' } : {} }, response);
  return response;
}

beforeEach(() => {
  vi.stubEnv('GEMINI_API_KEY', 'test-key');
  vi.stubEnv('GEMINI_NUTRITION_MODEL', '');
  vi.stubEnv('GEMINI_NUTRITION_AUTO_ACCEPT', 'false');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('transcribe las columnas por separado, conserva ceros y contrasta el redondeo', async () => {
  vi.stubEnv('GEMINI_NUTRITION_AUTO_ACCEPT', 'true');
  const fetch = vi.fn().mockResolvedValueOnce(answer(perServing, per100));
  vi.stubGlobal('fetch', fetch);

  const response = await post();

  expect(response.status).toHaveBeenCalledWith(200);
  expect(response.json).toHaveBeenCalledWith({ autoAccept: true, reading: {
    multipleColumns: true, serving: { cantidad_base: '30', unidad: 'gr' },
    values: { cantidad_base: '100', unidad: 'gr', calorias: '42', proteina: '8.8', carbohidratos: '2', grasa: '0' },
    columns: [expect.objectContaining({ label: 'Por 100 g' }), expect.objectContaining({ label: 'Por porción (30 g)' })],
  } });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({ model: 'gemini-4-hydrogen', store: false });
});

it('confirma una sola columna con otro modelo y la imagen con contraste ajustado', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(answer(perServing)).mockResolvedValueOnce(answer(perServing));
  vi.stubGlobal('fetch', fetch);

  const response = await post();

  expect(response.json).toHaveBeenCalledWith({ autoAccept: false, reading: expect.objectContaining({ multipleColumns: false }) });
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toMatchObject({ model: 'gemini-3.5-flash-lite',
    input: [expect.any(Object), { type: 'image', data: adjusted, mime_type: 'image/jpeg' }] });
});

it.each([
  ['un decimal contradictorio', [per100, { ...perServing, proteina: '26' }], [per100, perServing]],
  ['una cifra ausente en ambas lecturas', [{ ...perServing, grasa: null }], [{ ...perServing, grasa: null }]],
  ['una porción en la unidad equivocada', [per100, { ...perServing, unidad: 'ml' }], [per100, perServing]],
])('devuelve una lectura vacía ante %s', async (_name, first, second) => {
  const fetch = vi.fn().mockResolvedValueOnce(answer(...first)).mockResolvedValueOnce(answer(...second));
  vi.stubGlobal('fetch', fetch);
  vi.stubEnv('GEMINI_NUTRITION_AUTO_ACCEPT', 'true');

  const response = await post();

  expect(response.json).toHaveBeenCalledWith({ autoAccept: false, reading: null });
});

it('rechaza sesiones e imágenes inválidas antes de enviar una foto, y distingue una caída del proveedor', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 429 }));
  vi.stubGlobal('fetch', fetch);

  expect((await post(false)).status).toHaveBeenCalledWith(401);
  expect((await post(true, { image: 'no es un JPEG', secondView: adjusted })).status).toHaveBeenCalledWith(400);
  expect(fetch).not.toHaveBeenCalled();
  expect((await post()).status).toHaveBeenCalledWith(503);
});

it('rechaza modelos fuera del nivel gratuito antes de llamar al proveedor', async () => {
  vi.stubEnv('GEMINI_NUTRITION_MODEL', 'gemini-4-neon');
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);

  expect((await post()).status).toHaveBeenCalledWith(503);
  expect(fetch).not.toHaveBeenCalled();
});

it('devuelve indisponibilidad cuando se agota la cuota durante la segunda lectura', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(answer(perServing)).mockResolvedValueOnce(new Response(null, { status: 429 }));
  vi.stubGlobal('fetch', fetch);

  expect((await post()).status).toHaveBeenCalledWith(503);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('deriva al lector local una etiqueta de producto preparado o de cuchara medidora', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ status: 'completed', steps: [{
    type: 'model_output', content: [{ type: 'text', text: JSON.stringify({
      porcion: serving, columnas: [per100, perServing], formato_especial: true,
    }) }],
  }] })));
  expect((await post()).status).toHaveBeenCalledWith(422);
});
