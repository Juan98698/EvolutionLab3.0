import type { VercelRequest, VercelResponse } from './_lib/types';
import { fetchOpenFoodFactsBarcode, fetchOpenFoodFactsProducts } from '../src/lib/openFoodFacts.js';
import { normalizeFoodBarcode } from '../src/lib/foodBarcode.js';

const providerHeaders = {
  'User-Agent': 'EvolutionLab/3.0 (soporte@evolutionlab.app)',
  Accept: 'application/json',
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Utiliza GET.', products: [] });

  if (req.query.barcode !== undefined) {
    const code = typeof req.query.barcode === 'string' ? req.query.barcode : '';
    if (!normalizeFoodBarcode(code)) return res.status(400).json({ error: 'Código de barras inválido.' });
    try {
      const product = await fetchOpenFoodFactsBarcode(code, providerHeaders);
      res.setHeader('Cache-Control', product ? 's-maxage=3600, stale-while-revalidate=86400' : 's-maxage=60');
      return res.status(200).json({ product });
    } catch {
      return res.status(503).json({ error: 'La búsqueda por código de barras no está disponible por el momento.' });
    }
  }

  const term = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (term.length < 2 || term.length > 120) {
    return res.status(400).json({ error: 'La consulta debe tener entre 2 y 120 caracteres.', products: [] });
  }

  try {
    const products = await fetchOpenFoodFactsProducts(term, providerHeaders);
    res.setHeader('Cache-Control', products.length ? 's-maxage=3600, stale-while-revalidate=86400' : 's-maxage=60');
    return res.status(200).json({ products });
  } catch {
    return res.status(503).json({ error: 'El catálogo de supermercado no está disponible por el momento.', products: [] });
  }
}
