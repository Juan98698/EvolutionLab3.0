import type { FoodItem } from '../types/nutrition.types';
import { normalizeFoodBarcode } from './foodBarcode.js';

const PRODUCT_FIELDS = [
  'code', 'product_name', 'product_name_es', 'product_name_en', 'brands', 'nutriments', 'quantity',
  'product_quantity_unit', 'nutrition_data_per', 'serving_quantity', 'serving_quantity_unit', 'serving_size',
].join(',');

interface OpenFoodFactsProduct {
  code?: string;
  product_name?: string;
  product_name_es?: string;
  product_name_en?: string;
  brands?: string | string[];
  nutriments?: Record<string, unknown>;
  quantity?: string;
  product_quantity_unit?: string;
  nutrition_data_per?: string;
  serving_quantity?: string | number;
  serving_quantity_unit?: string;
  serving_size?: string;
}

interface ProductResponse {
  product?: OpenFoodFactsProduct | null;
  products?: OpenFoodFactsProduct[];
  hits?: OpenFoodFactsProduct[];
  error?: string;
}

export interface BarcodeFoodLookup {
  nombre: string;
  marca: string;
  unidad: 'gr' | 'ml';
  food?: FoodItem;
}

export function normalizeFoodSearchText(text: string): string {
  return (text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

function nutrient(value: unknown): number | undefined {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function productIdentity(product: OpenFoodFactsProduct) {
  const name = [product?.product_name_es, product?.product_name, product?.product_name_en]
    .find(value => typeof value === 'string' && value.trim())?.trim();
  if (!name || /\b(micellar|shampoo|champú|crema corporal|lotion|jabón|soap|cleanser|serum|mascarilla|conditioner|detergente|cleaner)\b/i.test(name)) return;

  const brand = (Array.isArray(product.brands) ? product.brands.join(', ') : typeof product.brands === 'string' ? product.brands : '').trim();
  const unit = product.product_quantity_unit || (typeof product.quantity === 'string' ? product.quantity.match(/\d\s*(ml|cl|l|kg|gr|g)\b/i)?.[1] : undefined);
  const liquid = product.nutrition_data_per === '100ml' || (unit
    ? /^(ml|cl|l)$/i.test(unit)
    : /\b(leche|bebida|jugo|néctar|nectar|drink|agua|water|aceite|oil|kumis|soda|gaseosa|refresco|vinagre|té|tea|café|coffee|smoothie|shake)\b/i.test(name));
  return { nombre: name, marca: brand, unidad: liquid ? 'ml' as const : 'gr' as const };
}

function readServingQuantity(product: OpenFoodFactsProduct, unit: 'gr' | 'ml'): number | undefined {
  const matchesUnit = (value: string) => unit === 'gr' ? /^gr?$/i.test(value) : /^ml$/i.test(value);
  const reportedUnit = typeof product.serving_quantity_unit === 'string' ? product.serving_quantity_unit.trim() : '';
  if (reportedUnit && !matchesUnit(reportedUnit)) return;
  const normalized = nutrient(product.serving_quantity);
  if (reportedUnit && normalized !== undefined) return normalized > 0 && normalized <= 10_000 ? normalized : undefined;

  const label = product.serving_size;
  if (typeof label !== 'string' || /\d\s*[x×]\s*\d/i.test(label)) return;
  const sizes = [...label.matchAll(/(?:^|[\s(])(\d+(?:[.,]\d+)?)\s*(ml|gr|g)\b/gi)];
  if (sizes.length !== 1 || !matchesUnit(sizes[0][2])) return;
  const quantity = Number(sizes[0][1].replace(',', '.'));
  return quantity > 0 && quantity <= 10_000 && (!normalized || quantity === normalized) ? quantity : undefined;
}

function readProduct(product: OpenFoodFactsProduct): FoodItem | undefined {
  const identity = productIdentity(product);
  if (!identity) return;

  // Los campos sin sufijo pueden referirse a una porción. Usar solo la base normalizada.
  const nutrients = product.nutriments ?? {};
  const kcal = nutrient(nutrients['energy-kcal_100g']);
  const kj = nutrient(nutrients['energy-kj_100g']) ?? nutrient(nutrients.energy_100g);
  const energy = kcal ?? (kj === undefined ? undefined : kj / 4.184);
  const protein = nutrient(nutrients.proteins_100g);
  const carbs = nutrient(nutrients.carbohydrates_100g);
  const fat = nutrient(nutrients.fat_100g);
  if (energy === undefined || energy > 950 || protein === undefined || carbs === undefined || fat === undefined
    || protein > 100 || carbs > 100 || fat > 100) return;

  const { nombre: name, marca: brand, unidad } = identity;
  const code = typeof product.code === 'string' ? product.code.trim() : '';
  const label = brand && !normalizeFoodSearchText(name).includes(normalizeFoodSearchText(brand)) ? `${name} (${brand})` : name;
  const cantidadPorcion = readServingQuantity(product, unidad);

  return {
    id: `off_${code || normalizeFoodSearchText(label)}`,
    nombre: label, grupo: 'Mis Alimentos', cantidadBase: 100, unidad,
    ...(cantidadPorcion === undefined ? {} : { cantidadPorcion }),
    caloriasBase: Math.round(energy),
    proteinaBase: Math.round(protein * 10) / 10,
    carbohidratosBase: Math.round(carbs * 10) / 10,
    grasaBase: Math.round(fat * 10) / 10,
    esPersonalizado: true, fuente: 'Open Food Facts', marca: brand || undefined, codigoBarras: code || undefined,
  };
}

function completeProducts(products: OpenFoodFactsProduct[]) {
  const unique = new Map<FoodItem['id'], { product: OpenFoodFactsProduct; food: FoodItem }>();
  for (const product of products) {
    const food = readProduct(product);
    if (food && !unique.has(food.id)) unique.set(food.id, { product, food });
  }
  return [...unique.values()];
}

async function fetchProductJson(url: string, headers: HeadersInit = { Accept: 'application/json' }, allowNotFound = false): Promise<ProductResponse> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(url, { headers, signal: controller.signal });
    if (allowNotFound && response.status === 404) return { product: null };
    if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
      throw new Error('No se pudo consultar el catálogo de supermercado.');
    }
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchOpenFoodFactsBarcode(input: string, headers?: HeadersInit): Promise<OpenFoodFactsProduct | null> {
  const gtin = normalizeFoodBarcode(input);
  if (!gtin) return null;
  const literal = input.replace(/[\s-]/g, '');
  const candidates = [literal, ...[13, 12, 8].map(length => gtin.slice(-length))];
  const codes = [...new Set(candidates)].filter(code => normalizeFoodBarcode(code) === gtin);
  let incomplete: OpenFoodFactsProduct | null = null;
  for (const code of codes) {
    const data = await fetchProductJson(`https://world.openfoodfacts.org/api/v3/product/${code}?fields=${PRODUCT_FIELDS}`, headers, true);
    if (!data?.product || normalizeFoodBarcode(data.product.code || '') !== gtin) continue;
    if (readProduct(data.product)) return data.product;
    incomplete ??= data.product;
  }
  return incomplete;
}

export async function lookupOpenFoodFactsBarcode(input: string): Promise<BarcodeFoodLookup | null> {
  const code = input.replace(/[\s-]/g, '');
  if (!normalizeFoodBarcode(code)) return null;
  let product: OpenFoodFactsProduct | null | undefined;
  try {
    product = (await fetchProductJson(`/api/food-search?barcode=${encodeURIComponent(code)}`)).product;
  } catch {
    // A preview without the API uses the public lookup directly.
  }
  if (product === undefined) product = await fetchOpenFoodFactsBarcode(code);
  if (!product) return null;
  const identity = productIdentity(product);
  return identity ? { ...identity, food: readProduct(product) } : null;
}

export async function fetchOpenFoodFactsProducts(query: string, headers?: HeadersInit): Promise<OpenFoodFactsProduct[]> {
  const literal = query.toLowerCase().trim();
  const normalized = normalizeFoodSearchText(query);
  const terms = [...new Set([literal, normalized])];
  const searches = await Promise.allSettled(terms.map(async term => {
    const data = await fetchProductJson(`https://search.openfoodfacts.org/search?q=${encodeURIComponent(term)}&page_size=25`, headers);
    if (!Array.isArray(data?.hits)) throw new Error('Respuesta de búsqueda inválida.');
    return data.hits;
  }));
  const hits = searches.flatMap(search => search.status === 'fulfilled' ? search.value : []);
  const complete = completeProducts(hits);
  if (complete.length) return complete.map(({ product }) => product);

  // El índice puede devolver fichas sin macros incluso cuando el catálogo alternativo tiene datos completos.
  const fallback = new URL('https://world.openfoodfacts.org/cgi/search.pl');
  fallback.search = new URLSearchParams({ search_terms: normalized, search_simple: '1', action: 'process', json: '1', page_size: '25', fields: PRODUCT_FIELDS }).toString();
  try {
    const data = await fetchProductJson(fallback.toString(), headers);
    if (!Array.isArray(data?.products)) throw new Error('Respuesta de catálogo inválida.');
    return completeProducts(data.products).map(({ product }) => product);
  } catch (error) {
    if (searches.some(search => search.status === 'fulfilled')) return [];
    throw error;
  }
}

export async function searchOpenFoodFacts(query: string): Promise<FoodItem[]> {
  const term = query.trim();
  if (term.length < 2 || term.length > 120) return [];

  try {
    const data = await fetchProductJson(`/api/food-search?q=${encodeURIComponent(term)}`);
    if (!data?.error && Array.isArray(data?.products)) {
      const complete = completeProducts(data.products);
      if (complete.length || !data.products.length) return complete.map(({ food }) => food);
    }
  } catch {
    // Los entornos locales pueden carecer del proxy. Aplicar las mismas reglas en la búsqueda directa.
  }
  const products = await fetchOpenFoodFactsProducts(term);
  return completeProducts(products).map(({ food }) => food);
}
