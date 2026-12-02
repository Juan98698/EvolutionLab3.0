import { normalizeFoodBarcode } from './foodBarcode';
import type { SharedFoodLabel } from './nutritionLabel';
import { lookupOpenFoodFactsBarcode, normalizeFoodSearchText } from './openFoodFacts';
import { readFoodScoopCount } from './foodScoopPortion';
import { supabase } from './supabaseClient';
import type { FoodItem } from '../types/nutrition.types';

const selections = 'codigo_barras, nombre, marca, grupo, unidad, cantidad_base, calorias, proteina, carbohidratos, grasa';
const selectionsWithPortion = `${selections}, porcion_cucharas`;
const table = 'alimentos_compartidos';

function toFood(row: SharedFoodLabel): FoodItem {
  const brand = row.marca;
  const name = brand && !normalizeFoodSearchText(row.nombre).includes(normalizeFoodSearchText(brand))
    ? `${row.nombre} (${brand})` : row.nombre;
  const scoops = row.unidad === 'gr' ? readFoodScoopCount(row.porcion_cucharas) : undefined;
  const base = Number(row.cantidad_base);
  return {
    id: `shared_${row.codigo_barras}`, nombre: name, grupo: row.grupo, unidad: row.unidad,
    cantidadBase: base, caloriasBase: Number(row.calorias), proteinaBase: Number(row.proteina),
    carbohidratosBase: Number(row.carbohidratos), grasaBase: Number(row.grasa),
    marca: brand || undefined, codigoBarras: row.codigo_barras, fuente: 'Etiqueta compartida por un entrenador',
    ...(scoops && { cantidadPorcion: base, cucharasPorcion: scoops }),
  };
}

export function mergeSupermarketFoods(primary: FoodItem[], shared: FoodItem[]): FoodItem[] {
  const unique = new Map<string, FoodItem>();
  for (const food of [...primary, ...shared]) {
    const key = normalizeFoodBarcode(food.codigoBarras ?? '') || String(food.id);
    if (!unique.has(key) || (food.cucharasPorcion && !unique.get(key)?.cucharasPorcion)) unique.set(key, food);
  }
  return [...unique.values()];
}

export async function searchSharedFoods(term: string): Promise<FoodItem[]> {
  const code = normalizeFoodBarcode(term);
  const tokens = normalizeFoodSearchText(term).match(/[\p{L}\p{N}]+/gu)?.slice(0, 6) ?? [];
  if (!code && !tokens.length) return [];
  function search(columns: string) {
    let query = supabase.from(table).select(columns);
    if (code) query = query.eq('codigo_barras', code);
    else for (const token of tokens) query = query.ilike('busqueda', `%${token}%`);
    return query.order('nombre').limit(30).overrideTypes<SharedFoodLabel[], { merge: false }>();
  }
  let result = await search(selectionsWithPortion);
  if (result.error?.code === '42703' || result.error?.code === 'PGRST204') result = await search(selections);
  const { data, error } = result;
  if (error) throw error;
  return (data ?? []).map(toFood);
}

export async function findFoodByBarcode(barcode: string) {
  const [official, shared] = await Promise.allSettled([lookupOpenFoodFactsBarcode(barcode), searchSharedFoods(barcode)]);
  const identity = official.status === 'fulfilled' ? official.value : null;
  const existing = shared.status === 'fulfilled' ? shared.value[0] : undefined;
  return { identity, food: existing?.cucharasPorcion ? existing : identity?.food ?? existing,
    lookupFailed: official.status === 'rejected' || shared.status === 'rejected' };
}

export async function publishSharedFood(label: SharedFoodLabel): Promise<{ food: FoodItem; existing: boolean }> {
  const hasScoops = label.porcion_cucharas != null;
  const { data, error } = await supabase.from(table).insert(label).select(hasScoops ? selectionsWithPortion : selections).single()
    .overrideTypes<SharedFoodLabel, { merge: false }>();
  if (!error && data) return { food: toFood(data), existing: false };
  if (error?.code === '23505') {
    if (hasScoops) {
      const updated = await supabase.from(table).update({ porcion_cucharas: label.porcion_cucharas })
        .eq('codigo_barras', label.codigo_barras).eq('unidad', label.unidad).eq('cantidad_base', label.cantidad_base)
        .eq('calorias', label.calorias).eq('proteina', label.proteina).eq('carbohidratos', label.carbohidratos).eq('grasa', label.grasa)
        .is('porcion_cucharas', null).select(selectionsWithPortion).maybeSingle();
      if (updated.error) throw new Error('No se pudo completar la porción en la ficha compartida.');
      if (updated.data) return { food: toFood(updated.data as SharedFoodLabel), existing: false };
    }
    const [food] = await searchSharedFoods(label.codigo_barras);
    if (food) {
      if (hasScoops && !food.cucharasPorcion) throw new Error('La ficha ya existe. Su autor puede completar la medida con la misma base y los mismos macros.');
      return { food, existing: true };
    }
  }
  if (hasScoops && (error?.code === '42703' || error?.code === 'PGRST204')) {
    throw new Error('El catálogo aún no permite guardar la medida en cucharas. Conserva la foto hasta que se actualice.');
  }
  if (error?.code === 'PGRST205' || error?.code === '42P01') {
    throw new Error('El catálogo compartido todavía no está habilitado en este entorno. Conserva la foto y vuelve a intentar.');
  }
  throw new Error('No se pudo publicar la ficha. Revisa tu conexión y vuelve a intentar.');
}
