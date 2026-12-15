import { createRequire } from 'node:module';
import { setTimeout as wait } from 'node:timers/promises';
import { readGeminiFoodLabel } from '../api/_lib/geminiFoodLabel.ts';

if (process.env.VERCEL_ENV !== 'preview') throw new Error('Esta prueba usa exclusivamente la clave de Preview.');
const key = process.env.GEMINI_API_KEY;
const model = process.env.GEMINI_NUTRITION_MODEL;
if (!key || model !== 'gemini-3.5-flash-lite') throw new Error('Falta la configuración gratuita de Preview.');
const sharp = createRequire('/tmp/evolution-label-qa/package.json')('sharp');

const labels = [
  ['quesito', 'https://colanta.com/wp-content/uploads/Quesito-Colanta-al-vacio-x200g.-Tabla-1252-x-687-1-scaled.jpg', [[100, 'gr', 279, 18, 0, 23], [30, 'gr', 83, 5.3, 0, 6.9]]],
  ['tostadas', 'https://d1tiendas.vtexassets.com/arquivos/ids/198867', [[100, 'gr', 374, 13, 65, 7.6], [32, 'gr', 120, 4.2, 21, 2.4]]],
  ['atún', 'https://d1tiendas.vtexassets.com/arquivos/ids/206360', [[100, 'gr', 170, 28, 1.2, 5.9], [60, 'gr', 102, 17, 0.7, 3.5]]],
  ['kumis', 'https://d1tiendas.vtexassets.com/arquivos/ids/208328', [[100, 'ml', 98, 3.2, 14, 3.2], [150, 'ml', 146, 4.8, 21, 4.8]]],
  ['mortadela', 'https://mercacentro.vtexassets.com/arquivos/ids/166117', [[100, 'gr', 183, 13, 8.5, 11], [36, 'gr', 66, 4.6, 3.1, 4]]],
  ['espagueti', 'https://images.openfoodfacts.org/images/products/770/208/501/3021/nutrition_es.13.full.jpg', [[80, 'gr', 280, 11, 59, 0]]],
];

const publicFetch = globalThis.fetch.bind(globalThis);
let providerCalls = 0;
globalThis.fetch = async (url, options) => {
  if (new URL(url).hostname !== 'generativelanguage.googleapis.com') return publicFetch(url, options);
  const { model: usedModel } = JSON.parse(options.body);
  for (let attempt = 0; ; attempt++) {
    if (providerCalls > 0) await wait(attempt === 0 ? 3000 : 8500);
    const response = await publicFetch(url, { ...options, signal: AbortSignal.timeout(20_000) });
    providerCalls++;
    const problem = response.ok ? undefined : (await response.clone().json().catch(() => ({}))).error;
    const detail = typeof problem?.message === 'string' ? problem.message.replaceAll(key, '[oculto]').slice(0, 230) : undefined;
    console.log('GEMINI_QA_REQUEST', JSON.stringify({ model: usedModel, status: response.status, detail }));
    if (response.status !== 503 || attempt === 1) return response;
  }
};

let correct = 0;
let incorrect = 0;
let unavailable = 0;
let reviewed = 0;
for (const [label, url, expected] of labels) {
  try {
    const source = await publicFetch(url, { headers: { 'User-Agent': 'EvolutionLab/3.0 (soporte@evolutionlab.app)' }, signal: AbortSignal.timeout(18_000) });
    if (!source.ok) throw new Error(`Fuente pública: HTTP ${source.status}`);
    const image = sharp(Buffer.from(await source.arrayBuffer())).rotate().resize({ width: 2300, height: 2300, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' });
    const [first, second] = await Promise.all([
      image.clone().jpeg({ quality: 92 }).toBuffer(),
      image.clone().grayscale().normalise().jpeg({ quality: 92 }).toBuffer(),
    ]);
    const read = await readGeminiFoodLabel(key, model, first.toString('base64'), second.toString('base64'));
    if (!read) {
      reviewed++;
      console.log('GEMINI_QA_RESULT', JSON.stringify({ label, result: read === null ? 'sin corroborar' : 'OCR local' }));
      continue;
    }
    const observed = read.columns.map(({ values: v }) => [Number(v.cantidad_base), v.unidad, Number(v.calorias), Number(v.proteina), Number(v.carbohidratos), Number(v.grasa)]);
    const serving = [Number(read.serving.cantidad_base), read.serving.unidad];
    const matches = JSON.stringify(observed) === JSON.stringify(expected) && JSON.stringify(serving) === JSON.stringify(expected.at(-1).slice(0, 2));
    if (matches) correct++;
    else incorrect++;
    console.log('GEMINI_QA_RESULT', JSON.stringify({ label, result: matches ? 'correcta' : 'incorrecta', observed, serving, expected }));
  } catch (error) {
    unavailable++;
    console.log('GEMINI_QA_RESULT', JSON.stringify({ label, result: 'no disponible', detail: error.message.replaceAll(key, '[oculto]').slice(0, 230) }));
  }
}
console.log('GEMINI_QA_SUMMARY', JSON.stringify({ correct, incorrect, reviewed, unavailable, providerCalls }));
if (!correct || incorrect) throw new Error('La comparación con las cifras impresas no pasó.');
