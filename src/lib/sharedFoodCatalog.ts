import { normalizeFoodBarcode } from './foodBarcode';
import type { SharedFoodLabel } from './nutritionLabel';
import { lookupOpenFoodFactsBarcode, normalizeFoodSearchText } from './openFoodFacts';
import { supabase } from './supabaseClient';
import type { FoodItem } from '../types/nutrition.types';

const selections = 'codigo_barras, nombre, marca, grupo, unidad, cantidad_base, calorias, proteina, carbohidratos, grasa';
const table = 'alimentos_compartidos';

function toFood(row: SharedFoodLabel): FoodItem {
  const brand = row.marca;
  const name = brand && !normalizeFoodSearchText(row.nombre).includes(normalizeFoodSearchText(brand))
    ? `${row.nombre} (${brand})` : row.nombre;
  return {
    id: `shared_${row.codigo_barras}`, nombre: name, grupo: row.grupo, unidad: row.unidad,
    cantidadBase: Number(row.cantidad_base), caloriasBase: Number(row.calorias), proteinaBase: Number(row.proteina),
    carbohidratosBase: Number(row.carbohidratos), grasaBase: Number(row.grasa),
    marca: brand || undefined, codigoBarras: row.codigo_barras, fuente: 'Etiqueta compartida por un entrenador',
  };
}

export function mergeSupermarketFoods(primary: FoodItem[], shared: FoodItem[]): FoodItem[] {
  const unique = new Map<string, FoodItem>();
  for (const food of [...primary, ...shared]) {
    const key = normalizeFoodBarcode(food.codigoBarras ?? '') || String(food.id);
    if (!unique.has(key)) unique.set(key, food);
  }
  return [...unique.values()];
}

export async function searchSharedFoods(term: string): Promise<FoodItem[]> {
  const code = normalizeFoodBarcode(term);
  let query = supabase.from(table).select(selections);
  if (code) {
    query = query.eq('codigo_barras', code);
  } else {
    const tokens = normalizeFoodSearchText(term).match(/[\p{L}\p{N}]+/gu)?.slice(0, 6);
    if (!tokens?.length) return [];
    for (const token of tokens) query = query.ilike('busqueda', `%${token}%`);
  }
  const { data, error } = await query.order('nombre').limit(30);
  if (error) throw error;
  return (data ?? []).map(row => toFood(row as SharedFoodLabel));
}

export async function findFoodByBarcode(barcode: string) {
  const [official, shared] = await Promise.allSettled([lookupOpenFoodFactsBarcode(barcode), searchSharedFoods(barcode)]);
  const identity = official.status === 'fulfilled' ? official.value : null;
  const existing = shared.status === 'fulfilled' ? shared.value[0] : undefined;
  return { identity, food: identity?.food ?? existing, lookupFailed: official.status === 'rejected' || shared.status === 'rejected' };
}

export async function publishSharedFood(label: SharedFoodLabel): Promise<{ food: FoodItem; existing: boolean }> {
  const { data, error } = await supabase.from(table).insert(label).select(selections).single();
  if (!error && data) return { food: toFood(data as SharedFoodLabel), existing: false };
  if (error?.code === '23505') {
    const [food] = await searchSharedFoods(label.codigo_barras);
    if (food) return { food, existing: true };
  }
  if (error?.code === 'PGRST205' || error?.code === '42P01') {
    throw new Error('El catálogo compartido todavía no está habilitado en este entorno. Conserva la foto y vuelve a intentar.');
  }
  throw new Error('No se pudo publicar la ficha. Revisa tu conexión y vuelve a intentar.');
}
