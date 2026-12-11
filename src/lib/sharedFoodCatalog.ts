import { normalizeFoodBarcode } from './foodBarcode';
import { correctedFood, getFoodCatalogCorrection } from './foodCatalogCorrections';
import { getFoodCatalogReviewReason } from './foodCatalogQuality';
import { getVerifiedPackagedFood, VERIFIED_PACKAGED_FOODS } from '../data/packagedFoodLabels';
import type { SharedFoodLabel } from './nutritionLabel';
import { lookupOpenFoodFactsBarcode, normalizeFoodSearchText } from './openFoodFacts';
import { readFoodScoopCount } from './foodScoopPortion';
import { withVerifiedFoodUnits } from './foodUnitPortion';
import { supabase } from './supabaseClient';
import type { FoodItem } from '../types/nutrition.types';

const selections = 'codigo_barras, nombre, marca, grupo, unidad, cantidad_base, calorias, proteina, carbohidratos, grasa';
const selectionsWithPortion = `${selections}, porcion_cucharas`;
const fullSelections = `${selectionsWithPortion}, cantidad_porcion`;
const table = 'alimentos_compartidos';

export function searchPackagedFoods(term: string): FoodItem[] {
  const tokens = normalizeFoodSearchText(term).match(/[\p{L}\p{N}]+/gu) ?? [];
  if (!tokens.length) return [];
  return VERIFIED_PACKAGED_FOODS.filter(food => {
    const label = normalizeFoodSearchText(`${food.nombre} ${food.marca}`);
    return tokens.every(token => label.includes(token));
  });
}

export function toSharedFood(row: SharedFoodLabel): FoodItem {
  const brand = row.marca;
  const name = brand && !normalizeFoodSearchText(row.nombre).includes(normalizeFoodSearchText(brand))
    ? `${row.nombre} (${brand})` : row.nombre;
  const scoops = row.unidad === 'gr' ? readFoodScoopCount(row.porcion_cucharas) : undefined;
  const base = Number(row.cantidad_base);
  const serving = scoops ? base : Number(row.cantidad_porcion) || undefined;
  return {
    id: `shared_${row.codigo_barras}`, nombre: name, grupo: row.grupo, unidad: row.unidad,
    cantidadBase: base, caloriasBase: Number(row.calorias), proteinaBase: Number(row.proteina),
    carbohidratosBase: Number(row.carbohidratos), grasaBase: Number(row.grasa),
    marca: brand || undefined, codigoBarras: row.codigo_barras, fuente: 'Etiqueta compartida por un entrenador',
    ...(serving && { cantidadPorcion: serving }),
    ...(scoops && { cucharasPorcion: scoops }),
  };
}

export function hasBarcodeMacros(food: FoodItem): boolean {
  return (food.unidad === 'ml' || food.unidad === 'gr' || Boolean(food.correccionCatalogoVersion)) &&
    Number.isFinite(food.cantidadBase) && food.cantidadBase > 0 && food.cantidadBase <= 10_000 &&
    [food.caloriasBase, food.proteinaBase, food.carbohidratosBase, food.grasaBase].every(value => Number.isFinite(value) && value >= 0) &&
    !getFoodCatalogReviewReason(food);
}

export function hasBarcodeNutrition(food: FoodItem): boolean {
  const serving = food.cantidadPorcion ?? 0;
  return hasBarcodeMacros(food) && Number.isFinite(serving) && serving > 0 && serving <= 10_000;
}

export function mergeSupermarketFoods(primary: FoodItem[], shared: FoodItem[]): FoodItem[] {
  const unique = new Map<string, FoodItem>();
  for (const food of [...shared, ...primary]) {
    const key = normalizeFoodBarcode(food.codigoBarras ?? '') || String(food.id);
    const current = unique.get(key);
    if (!current || (food.correccionCatalogoVersion ?? 0) > (current.correccionCatalogoVersion ?? 0)
      || (!current.correccionCatalogoVersion && food.cucharasPorcion && !current.cucharasPorcion)) unique.set(key, food);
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
  let result = await search(fullSelections);
  if (result.error?.code === '42703' || result.error?.code === 'PGRST204') result = await search(selectionsWithPortion);
  if (result.error?.code === '42703' || result.error?.code === 'PGRST204') result = await search(selections);
  const { data, error } = result;
  if (error) throw error;
  return (data ?? []).map(toSharedFood);
}

export async function findFoodByBarcode(barcode: string, library: FoodItem[] = [], includeShared = true, onExternalLookup?: () => void) {
  const code = normalizeFoodBarcode(barcode);
  if (!code) return { identity: null, food: undefined, lookupFailed: false };

  const local = library.find(food => normalizeFoodBarcode(food.codigoBarras ?? '') === code && hasBarcodeMacros(food));
  const label = getVerifiedPackagedFood(code);
  const verified = local && hasBarcodeNutrition(local) ? withVerifiedFoodUnits(local)
    : label && hasBarcodeNutrition(label) ? label : undefined;
  // For an unknown code, check the shared catalog and its corrections together.
  // The correction always takes precedence, even when the shared row arrives first.
  const shared = includeShared && !verified ? searchSharedFoods(code).then(
    foods => ({ food: foods[0], failed: false }),
    () => ({ food: undefined, failed: true }),
  ) : undefined;
  if (includeShared) {
    const correction = await getFoodCatalogCorrection(code).catch(() => null);
    if (correction) return { identity: null, food: correctedFood(correction, label), lookupFailed: false };
  }
  if (verified) return { identity: null, food: verified, lookupFailed: false };
  const sharedResult = await shared;
  const existing = sharedResult?.food;
  if (existing && hasBarcodeNutrition(existing)) return { identity: null, food: existing, lookupFailed: false };

  onExternalLookup?.();
  const official = await lookupOpenFoodFactsBarcode(barcode).then(
    identity => ({ identity, failed: false }),
    () => ({ identity: null, failed: true }),
  );
  const { identity } = official;
  const choices = [existing, identity?.food, local].filter((food): food is FoodItem => food !== undefined);
  return { identity, food: choices.find(hasBarcodeNutrition) ?? choices.find(hasBarcodeMacros),
    lookupFailed: official.failed || Boolean(sharedResult?.failed) };
}

export async function publishSharedFood(label: SharedFoodLabel): Promise<{ food: FoodItem; existing: boolean }> {
  const hasScoops = label.porcion_cucharas != null;
  const hasServing = label.cantidad_porcion != null;
  const { data, error } = await supabase.from(table).insert(label).select(hasServing ? fullSelections : hasScoops ? selectionsWithPortion : selections).single()
    .overrideTypes<SharedFoodLabel, { merge: false }>();
  if (!error && data) return { food: toSharedFood(data), existing: false };
  if (error?.code === '23505') {
    if (hasScoops) {
      const updated = await supabase.from(table).update({ porcion_cucharas: label.porcion_cucharas })
        .eq('codigo_barras', label.codigo_barras).eq('unidad', label.unidad).eq('cantidad_base', label.cantidad_base)
        .eq('calorias', label.calorias).eq('proteina', label.proteina).eq('carbohidratos', label.carbohidratos).eq('grasa', label.grasa)
        .is('porcion_cucharas', null).select(selectionsWithPortion).maybeSingle();
      if (updated.error) throw new Error('No se pudo completar la porción en la ficha compartida.');
      if (updated.data) return { food: toSharedFood(updated.data as SharedFoodLabel), existing: false };
    }
    const [food] = await searchSharedFoods(label.codigo_barras);
    if (food) {
      if (hasScoops && !food.cucharasPorcion) throw new Error('La ficha ya existe. Su autor puede completar la medida con la misma base y los mismos macros.');
      if (hasServing && !hasBarcodeNutrition(food)) {
        throw new Error('Ya existe una ficha compartida sin porción. Puedes guardar la ficha revisada en tu biblioteca.');
      }
      return { food, existing: true };
    }
  }
  if (hasScoops && (error?.code === '42703' || error?.code === 'PGRST204')) {
    throw new Error('El catálogo aún no permite guardar la medida en cucharas. Conserva la foto hasta que se actualice.');
  }
  if (hasServing && (error?.code === '42703' || error?.code === 'PGRST204')) {
    throw new Error('El catálogo aún no permite guardar el tamaño de porción. Conserva la foto hasta que se actualice.');
  }
  if (error?.code === 'PGRST205' || error?.code === '42P01') {
    throw new Error('El catálogo compartido todavía no está habilitado en este entorno. Conserva la foto y vuelve a intentar.');
  }
  throw new Error('No se pudo publicar la ficha. Revisa tu conexión y vuelve a intentar.');
}
