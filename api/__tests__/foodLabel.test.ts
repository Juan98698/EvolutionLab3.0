// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import handler from '../food-label';
import type { VercelRequest, VercelResponse } from '../_lib/types';

const { nextUser, reserveQuota } = vi.hoisted(() => {
  let id = 0;
  return { nextUser: () => `trainer-${++id}`, reserveQuota: vi.fn() };
});
vi.mock('../_lib/foodLabelQuota', () => ({ foodLabelQuota: () => reserveQuota }));
vi.mock('../_lib/verifyAuth', () => ({
  verifyAuth: async (req: VercelRequest) => req.headers.authorization
    ? { user: { id: nextUser() } } : { error: 'Acceso no autorizado.', status: 401 },
  isAuthError: (result: object) => 'error' in result,
}));

const original = '/9j/AAAA';
const adjusted = '/9j/BBBB';
const serving = { cantidad: '30', unidad: 'g' };
const per100 = { base: '100', cantidad: '100', unidad: 'g', calorias: '42', proteina: '8,8', carbohidratos: '2', grasa: '0' };
const perServing = { base: 'porcion', ...serving, calorias: '13', proteina: '2,6', carbohidratos: '0,6', grasa: '0' };

function answer(...columnas: unknown[]) {
  return geminiAnswer({ porcion: serving, columnas, formato_especial: false });
}

function geminiAnswer(payload: unknown) {
  return Response.json({ status: 'completed', steps: [{ type: 'model_output', content: [{
    type: 'text', text: JSON.stringify(payload),
  }] }] });
}

async function post(authorized = true, body: { image: string; secondView: string; purpose?: 'personal' } = { image: original, secondView: adjusted }) {
  const response: VercelResponse = {
    setHeader: vi.fn(), status: vi.fn(() => response), json: vi.fn(() => response), end: vi.fn(),
  };
  await handler({ method: 'POST', body, query: {}, headers: authorized ? { authorization: 'Bearer token' } : {} }, response);
  return response;
}

it('usa Flash-Lite una sola vez en Crear cuando obtiene todos los nutrientes', async () => {
  vi.stubEnv('GEMINI_NUTRITION_MODEL', 'gemini-4-hydrogen');
  const fetch = vi.fn().mockResolvedValueOnce(geminiAnswer({
    porcion: serving, columnas: [perServing, per100], formato_especial: false, nombre: 'Yogur natural', marca: 'Marca de prueba',
  }));
  vi.stubGlobal('fetch', fetch);

  const response = await post(true, { image: original, secondView: adjusted, purpose: 'personal' });

  expect(response.json).toHaveBeenCalledWith({ autoAccept: false, reading: expect.objectContaining({
    serving: { cantidad_base: '30', unidad: 'gr' },
    identity: { name: 'Yogur natural', brand: 'Marca de prueba' },
    values: { cantidad_base: '100', unidad: 'gr', calorias: '42', proteina: '8.8', carbohidratos: '2', grasa: '0' },
  }) });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({ model: 'gemini-3.5-flash-lite', store: false, input: [
    expect.any(Object), { type: 'image', data: original }, { type: 'image', data: adjusted },
  ] });
});

it('pide a Hydrogen completar cifras de Crear sin cambiar las cifras legibles ni la identidad', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(geminiAnswer({ porcion: serving, columnas: [{ ...per100, grasa: null }], nombre: 'Yogur natural' }))
    .mockResolvedValueOnce(answer(per100));
  vi.stubGlobal('fetch', fetch);
  const response = await post(true, { image: original, secondView: adjusted, purpose: 'personal' });

  expect(fetch.mock.calls.map(([, request]) => JSON.parse(request.body).model)).toEqual(['gemini-3.5-flash-lite', 'gemini-4-hydrogen']);
  expect(JSON.parse(fetch.mock.calls[1][1].body).input).toMatchObject([
    expect.any(Object), { type: 'image', data: original }, { type: 'image', data: adjusted },
  ]);
  expect(response.json).toHaveBeenCalledWith({ autoAccept: false, reading: expect.objectContaining({
    identity: expect.objectContaining({ name: 'Yogur natural' }),
    values: expect.objectContaining({ proteina: '8.8', grasa: '0' }),
  }) });
});

it('carga una tabla por 100 ml sin suponer un nombre, una porción o un nutriente ausente', async () => {
  const incomplete = {
    porcion: { cantidad: null, unidad: null }, columnas: [{ ...per100, unidad: 'ml', grasa: null }],
    nombre: 'Información nutricional', marca: null,
  };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(geminiAnswer(incomplete)).mockResolvedValueOnce(geminiAnswer(incomplete)));
  const response = await post(true, { image: original, secondView: adjusted, purpose: 'personal' });
  const { reading } = vi.mocked(response.json).mock.calls[0][0];
  expect(reading.values).toEqual({ cantidad_base: '100', unidad: 'ml', calorias: '42', proteina: '8.8', carbohidratos: '2' });
  expect(reading).not.toHaveProperty('identity');
  expect(reading).not.toHaveProperty('serving');
});

it('omite una cifra que contradice la otra columna y conserva los otros nutrientes', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(answer(per100, { ...perServing, proteina: '26' }))
    .mockResolvedValueOnce(answer(per100, perServing)));
  const response = await post(true, { image: original, secondView: adjusted, purpose: 'personal' });
  const { reading } = vi.mocked(response.json).mock.calls[0][0];
  expect(reading.values).toEqual({ cantidad_base: '100', unidad: 'gr', calorias: '42', carbohidratos: '2', grasa: '0' });
  expect(reading.columns[1].values).not.toHaveProperty('proteina');
});

it('conserva la lectura parcial de Crear para revisión si Hydrogen está indisponible', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(answer({ ...per100, grasa: null }))
    .mockResolvedValueOnce(new Response(null, { status: 429 })));
  const response = await post(true, { image: original, secondView: adjusted, purpose: 'personal' });

  expect(response.status).toHaveBeenCalledWith(200);
  const { reading, autoAccept } = vi.mocked(response.json).mock.calls[0][0];
  expect(autoAccept).toBe(false);
  expect(reading.values).toMatchObject({ proteina: '8.8' });
  expect(reading.values).not.toHaveProperty('grasa');
});

it('conserva el peso y el número de cucharas impresos del producto como se vende', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(geminiAnswer({
    porcion: serving, columnas: [perServing], formato_especial: true, cucharas: '1,5',
  })));
  const response = await post(true, { image: original, secondView: adjusted, purpose: 'personal' });
  expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ reading: expect.objectContaining({
    serving: { cantidad_base: '30', unidad: 'gr' }, scoops: 1.5,
    values: expect.objectContaining({ cantidad_base: '30', calorias: '13' }),
  }) }));
});

it('conserva una base preparada explícita sin convertir el agua de la mezcla en una porción', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(geminiAnswer({
    preparado: true, porcion: { cantidad: null, unidad: null }, formato_especial: true,
    columnas: [
      { ...per100, unidad: 'ml', calorias: '61', proteina: '13', carbohidratos: '0.9', grasa: '0.6' },
      { ...perServing, cantidad: null, unidad: null, calorias: '122' },
    ],
  })));
  const response = await post(true, { image: original, secondView: adjusted, purpose: 'personal' });
  const { reading } = vi.mocked(response.json).mock.calls[0][0];
  expect(reading.prepared).toBe(true);
  expect(reading.values).toEqual({ cantidad_base: '100', unidad: 'ml', calorias: '61', proteina: '13', carbohidratos: '0.9', grasa: '0.6' });
  expect(reading).not.toHaveProperty('serving');
});

beforeEach(() => {
  reserveQuota.mockReset().mockResolvedValue('allowed');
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
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({ model: 'gemini-3.5-flash-lite', store: false });
});

it('confirma una sola columna con Hydrogen después de leer la primera vista con Flash-Lite', async () => {
  vi.stubEnv('GEMINI_NUTRITION_MODEL', 'gemini-4-hydrogen');
  const fetch = vi.fn().mockResolvedValueOnce(answer(perServing)).mockResolvedValueOnce(answer(perServing));
  vi.stubGlobal('fetch', fetch);

  const response = await post();

  expect(response.json).toHaveBeenCalledWith({ autoAccept: false, reading: expect.objectContaining({ multipleColumns: false }) });
  expect(fetch.mock.calls.map(([, request]) => JSON.parse(request.body))).toMatchObject([
    { model: 'gemini-3.5-flash-lite', input: [expect.any(Object), { type: 'image', data: original, mime_type: 'image/jpeg' }] },
    { model: 'gemini-4-hydrogen', input: [expect.any(Object), { type: 'image', data: adjusted, mime_type: 'image/jpeg' }] },
  ]);
});

it.each([
  ['un decimal contradictorio', [{ ...perServing, proteina: '26' }], [perServing], 'proteina'],
  ['una cifra ausente en ambas lecturas', [{ ...perServing, grasa: null }], [{ ...perServing, grasa: null }], 'grasa'],
  ['una porción en la unidad equivocada', [per100, { ...perServing, unidad: 'ml' }], [per100, perServing], null],
])('conserva las cifras legibles para revisión ante %s', async (_name, first, second, missing) => {
  const fetch = vi.fn().mockResolvedValueOnce(answer(...first)).mockResolvedValueOnce(answer(...second));
  vi.stubGlobal('fetch', fetch);
  vi.stubEnv('GEMINI_NUTRITION_AUTO_ACCEPT', 'true');

  const response = await post();

  const result = vi.mocked(response.json).mock.calls[0][0];
  expect(result).toMatchObject({
    autoAccept: false,
    reading: { values: { unidad: 'gr', calorias: missing ? '13' : '42' } },
  });
  if (missing) expect(result.reading.values).not.toHaveProperty(missing);
  else expect(result.reading.columns).toEqual([expect.objectContaining({ label: 'Por 100 g' })]);
});

it('rechaza sesiones e imágenes inválidas antes de enviar una foto, y distingue una caída del proveedor', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 429 }));
  vi.stubGlobal('fetch', fetch);

  expect((await post(false)).status).toHaveBeenCalledWith(401);
  expect((await post(true, { image: 'no es un JPEG', secondView: adjusted })).status).toHaveBeenCalledWith(400);
  expect(fetch).not.toHaveBeenCalled();
  expect(reserveQuota).not.toHaveBeenCalled();
  expect((await post()).status).toHaveBeenCalledWith(503);
});

it('devuelve indisponibilidad sin clave antes de llamar al proveedor', async () => {
  vi.stubEnv('GEMINI_API_KEY', '');
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);

  expect((await post()).status).toHaveBeenCalledWith(503);
  expect(fetch).not.toHaveBeenCalled();
});

it('conserva el borrador si el proveedor limita la segunda lectura', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(answer(perServing)).mockResolvedValueOnce(new Response(null, { status: 429 }));
  vi.stubGlobal('fetch', fetch);

  const response = await post();
  expect(response.json).toHaveBeenCalledWith({ autoAccept: false, reading: expect.objectContaining({
    values: expect.objectContaining({ calorias: '13', grasa: '0' }),
  }) });
  expect(response.setHeader).toHaveBeenCalledWith('X-Food-Label-Hydrogen', 'attempted');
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

it.each(['account_limit', 'model_limit'])('responde 429 antes de llamar al proveedor ante %s', async status => {
  reserveQuota.mockResolvedValueOnce(status);
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);

  expect((await post()).status).toHaveBeenCalledWith(429);
  expect(reserveQuota).toHaveBeenCalledExactlyOnceWith('flash');
  expect(fetch).not.toHaveBeenCalled();
});

it('usa el lector local cuando no puede reservar la cuota inicial', async () => {
  reserveQuota.mockRejectedValueOnce(new Error('Base temporalmente indisponible'));
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);

  expect((await post()).status).toHaveBeenCalledWith(503);
  expect(fetch).not.toHaveBeenCalled();
});

it.each([false, true])('omite Hydrogen con presupuesto agotado y conserva el borrador (personal=%s)', async personal => {
  reserveQuota.mockResolvedValueOnce('allowed').mockResolvedValueOnce('model_limit');
  const fetch = vi.fn().mockResolvedValueOnce(answer({ ...perServing, grasa: null }));
  vi.stubGlobal('fetch', fetch);
  vi.stubEnv('GEMINI_NUTRITION_AUTO_ACCEPT', 'true');

  const response = await post(true, { image: original, secondView: adjusted, purpose: personal ? 'personal' : undefined });

  expect(reserveQuota.mock.calls).toEqual([['flash'], ['hydrogen']]);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(response.setHeader).toHaveBeenCalledWith('X-Food-Label-Hydrogen', 'not-attempted');
  const result = vi.mocked(response.json).mock.calls[0][0];
  expect(result.autoAccept).toBe(false);
  expect(result.reading.values).toMatchObject({ calorias: '13', proteina: '2.6' });
  expect(result.reading.values).not.toHaveProperty('grasa');
});

it('conserva una porción impresa aun cuando faltan las cifras nutricionales', async () => {
  reserveQuota.mockResolvedValueOnce('allowed').mockResolvedValueOnce('model_limit');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(answer()));
  vi.stubEnv('GEMINI_NUTRITION_AUTO_ACCEPT', 'true');

  const response = await post();

  expect(response.json).toHaveBeenCalledWith({ autoAccept: false, reading: {
    values: { cantidad_base: '30', unidad: 'gr' },
    serving: { cantidad_base: '30', unidad: 'gr' },
    multipleColumns: false,
  } });
});

it('completa un campo legible de la misma base y mantiene la revisión si no hay contraste', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(answer({ ...perServing, grasa: null })).mockResolvedValueOnce(answer(perServing));
  vi.stubGlobal('fetch', fetch);
  vi.stubEnv('GEMINI_NUTRITION_AUTO_ACCEPT', 'true');

  const response = await post();

  expect(response.json).toHaveBeenCalledWith({ autoAccept: false, reading: expect.objectContaining({
    values: expect.objectContaining({ calorias: '13', proteina: '2.6', grasa: '0' }),
  }) });
});
