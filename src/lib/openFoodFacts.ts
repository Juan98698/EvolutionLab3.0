import type { FoodItem } from '../types/nutrition.types';
import type { LabelDraft } from './nutritionLabel';
import { normalizeFoodBarcode } from './foodBarcode.js';

const PRODUCT_FIELDS = [
  'code', 'product_name', 'product_name_es', 'product_name_en', 'brands', 'nutriments', 'quantity',
  'product_quantity_unit', 'nutrition_data_per', 'serving_quantity', 'serving_quantity_unit', 'serving_size', 'categories_tags',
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
  categories_tags?: string[];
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
  unidad?: 'gr' | 'ml';
  cantidadPorcion?: number;
  nutrition?: Pick<LabelDraft, 'cantidad_base' | 'calorias' | 'proteina' | 'carbohidratos' | 'grasa'>;
  food?: FoodItem;
}

export function normalizeFoodSearchText(text: string): string {
  return (text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

function nutrient(value: unknown): number | undefined {
  if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+(?:[.,]\d+)?$/.test(value.trim()))) return;
  const parsed = Number(typeof value === 'string' ? value.trim().replace(',', '.') : value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function productIdentity(product: OpenFoodFactsProduct) {
  const name = [product?.product_name_es, product?.product_name, product?.product_name_en]
    .find(value => typeof value === 'string' && value.trim())?.trim();
  if (!name || /\b(micellar|shampoo|champú|crema corporal|lotion|jabón|soap|cleanser|serum|mascarilla|conditioner|detergente|cleaner)\b/i.test(name)) return;

  const brand = (Array.isArray(product.brands) ? product.brands.join(', ') : typeof product.brands === 'string' ? product.brands : '').trim();
  const string = (value: unknown) => typeof value === 'string' ? value.trim() : '';
  const unit = string(product.product_quantity_unit) || string(product.quantity).match(/\d\s*(ml|cl|l|kg|gr|g)\b/i)?.[1]
    || string(product.serving_quantity_unit) || string(product.serving_size).match(/\d\s*(ml|cl|l|kg|gr|g)\b/i)?.[1];
  const liquid = product.nutrition_data_per === '100ml' || /^(ml|cl|l)$/i.test(unit ?? '') || (!unit &&
    ((Array.isArray(product.categories_tags) && product.categories_tags.includes('en:beverages')) ||
      /\b(leche|bebida|jugo|néctar|nectar|drink|agua|water|aceite|oil|kumis|soda|gaseosa|refresco|vinagre|té|tea|café|coffee|smoothie|shake)\b/i.test(name)));
  const unidad = liquid ? 'ml' : /^(kg|gr|g)$/i.test(unit ?? '') ? 'gr' : undefined;
  return { nombre: name, marca: brand, unidad } satisfies Pick<BarcodeFoodLookup, 'nombre' | 'marca' | 'unidad'>;
}

function readServingQuantity(product: OpenFoodFactsProduct, unit: 'gr' | 'ml'): number | undefined {
  function inReferenceUnit(value: number | undefined, rawUnit: string) {
    if (value === undefined) return;
    const factors: Record<string, number | undefined> = unit === 'gr' ? { g: 1, gr: 1, kg: 1000 } : { ml: 1, cl: 10, l: 1000 };
    const factor = factors[rawUnit.toLowerCase()];
    if (factor === undefined) return;
    const amount = value * factor;
    return amount > 0 && amount <= 10_000 ? amount : undefined;
  }
  const reportedUnit = typeof product.serving_quantity_unit === 'string' ? product.serving_quantity_unit.trim() : '';
  const reported = inReferenceUnit(nutrient(product.serving_quantity), reportedUnit);
  const label = product.serving_size;
  if (typeof label !== 'string' || !label.trim()) return reported;
  if (/\d\s*[x×]\s*\d/i.test(label)) return;
  const sizes = [...label.matchAll(/(?:^|[\s(])(\d+(?:[.,]\d+)?)\s*(ml|cl|l|kg|gr|g)\b/gi)];
  if (!sizes.length) return reported;
  if (sizes.length !== 1) return;
  const printed = inReferenceUnit(nutrient(sizes[0][1]), sizes[0][2]);
  return reported === undefined || printed === reported ? printed : undefined;
}

function catalogNutrition(product: OpenFoodFactsProduct, unit: 'gr' | 'ml') {
  const nutrients = product.nutriments ?? {};
  const serving = readServingQuantity(product, unit);
  function values(base: number, suffix: '_100g' | '_serving') {
    const declared = typeof product.nutrition_data_per === 'string' ? product.nutrition_data_per.trim().toLowerCase() : '';
    const sameBasis = suffix === '_serving' ? declared === 'serving' : declared === '100g' || declared === '100ml';
    const read = (key: string) => nutrient(nutrients[key + suffix]) ?? (sameBasis ? nutrient(nutrients[key]) : undefined);
    const kcal = read('energy-kcal');
    const kj = read('energy-kj') ?? read('energy');
    const energy = kcal ?? (kj === undefined ? undefined : kj / 4.184);
    const decimal = (value: number | undefined, max: number, precision: number) =>
      value === undefined || value > max ? '' : String(Math.round(value * precision) / precision);
    return { cantidad_base: String(base), calorias: decimal(energy, base * 9.5, 1),
      proteina: decimal(read('proteins'), base, 10),
      carbohidratos: decimal(read('carbohydrates'), base, 10),
      grasa: decimal(read('fat'), base, 10) };
  }
  const count = ({ calorias, proteina, carbohidratos, grasa }: ReturnType<typeof values>) =>
    [calorias, proteina, carbohidratos, grasa].filter(value => value !== '').length;
  const standard = values(100, '_100g');
  const perServing = serving ? values(serving, '_serving') : undefined;
  const result = perServing && (count(perServing) > count(standard) ||
    (count(perServing) === 4 && product.nutrition_data_per === 'serving')) ? perServing : standard;
  return { nutrition: count(result) ? result : undefined, complete: count(result) === 4, serving };
}

function readBarcodeProduct(product: OpenFoodFactsProduct): BarcodeFoodLookup | undefined {
  const identity = productIdentity(product);
  if (!identity) return;
  // Open Food Facts normalizes per-100 values with the _100g suffix even for drinks.
  const { nombre: name, marca: brand, unidad = 'gr' } = identity;
  const { nutrition, complete, serving } = catalogNutrition(product, unidad);
  const amount = serving === undefined ? {} : { cantidadPorcion: serving };
  if (!nutrition || !complete) return { ...identity, ...amount, ...(nutrition && { unidad, nutrition }), food: undefined };
  const code = typeof product.code === 'string' ? product.code.trim() : '';
  const label = brand && !normalizeFoodSearchText(name).includes(normalizeFoodSearchText(brand)) ? `${name} (${brand})` : name;
  const food: FoodItem = {
    id: `off_${code || normalizeFoodSearchText(label)}`,
    nombre: label, grupo: 'Mis Alimentos', cantidadBase: Number(nutrition.cantidad_base), unidad,
    ...amount,
    caloriasBase: Number(nutrition.calorias), proteinaBase: Number(nutrition.proteina),
    carbohidratosBase: Number(nutrition.carbohidratos), grasaBase: Number(nutrition.grasa),
    esPersonalizado: true, fuente: 'Open Food Facts', marca: brand || undefined, codigoBarras: code || undefined,
  };
  return { ...identity, ...amount, unidad, nutrition, food };
}

function readProduct(product: OpenFoodFactsProduct) {
  return readBarcodeProduct(product)?.food;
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
  let partialCount = 0;
  let failure: unknown;
  for (const code of codes) {
    try {
      const data = await fetchProductJson(`https://world.openfoodfacts.org/api/v3/product/${code}?fields=${PRODUCT_FIELDS}`, headers, true);
      if (!data?.product || normalizeFoodBarcode(data.product.code || '') !== gtin) continue;
      const mapped = readBarcodeProduct(data.product);
      if (mapped?.food && mapped.cantidadPorcion) return data.product;
      if (!mapped) continue;
      const known = (mapped.nutrition ? Object.values(mapped.nutrition).filter(Boolean).length : 0) + Number(Boolean(mapped.cantidadPorcion));
      if (!incomplete || known > partialCount) {
        incomplete = data.product;
        partialCount = known;
      }
    } catch (error) {
      failure = error;
    }
  }
  if (!incomplete && failure) throw failure;
  return incomplete;
}

export async function lookupOpenFoodFactsBarcode(input: string): Promise<BarcodeFoodLookup | null> {
  const code = input.replace(/[\s-]/g, '');
  const gtin = normalizeFoodBarcode(code);
  if (!gtin) return null;
  let product: OpenFoodFactsProduct | null | undefined;
  try {
    product = (await fetchProductJson(`/api/food-search?barcode=${encodeURIComponent(code)}`)).product;
  } catch {
    // A preview without the API uses the public lookup directly.
  }
  if (product === undefined) product = await fetchOpenFoodFactsBarcode(code);
  if (!product || typeof product.code !== 'string' || normalizeFoodBarcode(product.code) !== gtin) return null;
  return readBarcodeProduct(product) ?? null;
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
