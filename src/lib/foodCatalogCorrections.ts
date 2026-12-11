import type { FoodItem } from '../types/nutrition.types';
import { normalizeFoodBarcode } from './foodBarcode';
import { normalizeFoodSearchText } from './openFoodFacts';
import { supabase } from './supabaseClient';

export const CORRECTION_UNITS = [
  ['gr', 'Gramos'], ['ml', 'Mililitros'], ['u', 'Unidades'], ['Tajada', 'Tajadas'], ['rebanada', 'Rebanadas'],
  ['scoop', 'Cucharas medidoras'], ['cucharada', 'Cucharadas'], ['cucharadita', 'Cucharaditas'],
  ['Taza', 'Tazas'], ['vaso', 'Vasos'], ['tableta', 'Tabletas'], ['sobre', 'Sobres'],
  ['capsula', 'Cápsulas'], ['cápsula', 'Cápsulas (ficha anterior)'],
] as const;

export interface FoodCorrectionValues {
  nombre: string;
  marca: string | null;
  grupo: FoodItem['grupo'];
  unidad: string;
  cantidad_base: number;
  cantidad_porcion: number | null;
  unidades_porcion: number | null;
  cucharas_porcion: number | null;
  calorias: number;
  proteina: number;
  carbohidratos: number;
  grasa: number;
}

export interface FoodCatalogCorrection extends FoodCorrectionValues {
  clave: string;
  alimento_id: string;
  version: number;
}

const TABLE = 'correcciones_alimentos';
const COLUMNS = 'clave,alimento_id,nombre,marca,grupo,unidad,cantidad_base,cantidad_porcion,unidades_porcion,cucharas_porcion,calorias,proteina,carbohidratos,grasa,version';

export function foodCorrectionKey(id: string | number, ownerId?: string | null): string {
  const key = String(id);
  if (ownerId && key.startsWith('personal_')) return `${ownerId}:${key}`;
  const barcode = /^(?:label|shared|off)_(\d+)$/.exec(key)?.[1];
  return (barcode && normalizeFoodBarcode(barcode)) || key;
}

export async function getFoodCatalogCorrection(key: string): Promise<FoodCatalogCorrection | null> {
  const { data, error } = await supabase.from(TABLE).select(COLUMNS).eq('clave', key).maybeSingle()
    .overrideTypes<FoodCatalogCorrection, { merge: false }>();
  if (error) throw error;
  return data;
}

export async function listFoodCatalogCorrections(publicOnly = false): Promise<FoodCatalogCorrection[]> {
  const corrections: FoodCatalogCorrection[] = [];
  for (;;) {
    let query = supabase.from(TABLE).select(COLUMNS).order('clave').limit(200);
    if (publicOnly) query = query.is('propietario_id', null);
    if (corrections.length) query = query.gt('clave', corrections[corrections.length - 1].clave);
    const { data, error } = await query.overrideTypes<FoodCatalogCorrection[], { merge: false }>();
    if (error) throw error;
    const rows = data ?? [];
    corrections.push(...rows);
    if (rows.length < 200) return corrections;
  }
}

export async function saveFoodCatalogCorrection(reportId: string, version: number, values: FoodCorrectionValues) {
  const { error } = await supabase.rpc('guardar_correccion_alimento', { p_reporte_id: reportId, p_version: version, p_ficha: values });
  if (error) throw error;
}

export async function editCatalogFood(id: string, ownerId: string | null, version: number, values: FoodCorrectionValues) {
  const { error } = await supabase.rpc('editar_ficha_alimento', {
    p_alimento_id: id, p_propietario_id: ownerId, p_version: version, p_ficha: values,
  });
  if (error) throw error;
}

export function correctedFood(correction: FoodCatalogCorrection, original?: FoodItem): FoodItem {
  const { clave, alimento_id, nombre, marca, grupo } = correction;
  return {
    ...(original ?? { id: alimento_id,
      codigoBarras: /^\d{14}$/.test(clave) ? clave : undefined }),
    nombre,
    marca: marca ?? undefined,
    grupo,
    subgrupo: original?.grupo === grupo ? original.subgrupo : undefined,
    unidad: correction.unidad,
    cantidadBase: correction.cantidad_base,
    cantidadPorcion: correction.cantidad_porcion ?? undefined,
    unidadesPorcion: correction.unidades_porcion ?? undefined,
    cucharasPorcion: correction.cucharas_porcion ?? undefined,
    caloriasBase: correction.calorias,
    proteinaBase: correction.proteina,
    carbohidratosBase: correction.carbohidratos,
    grasaBase: correction.grasa,
    fuente: 'Ficha corregida por administración',
    correccionCatalogoVersion: correction.version,
  };
}

export function withFoodCatalogCorrection(food: FoodItem, corrections: ReadonlyMap<string, FoodCatalogCorrection>, ownerId?: string): FoodItem {
  if (food.esPersonalizado && !ownerId) return food;
  const correction = corrections.get(foodCorrectionKey(food.esPersonalizado ? `personal_${food.id}` : food.id, ownerId));
  return correction && correction.version > (food.correccionCatalogoVersion ?? 0) ? correctedFood(correction, food) : food;
}

export function searchCorrectedFoods(term: string, corrections: ReadonlyMap<string, FoodCatalogCorrection>): FoodItem[] {
  const tokens = normalizeFoodSearchText(term).match(/[\p{L}\p{N}]+/gu) ?? [];
  if (!tokens.length) return [];
  return Array.from(corrections.values()).filter(row => {
    if (!/^(?:off|shared|label)_/.test(row.alimento_id)) return false;
    const name = normalizeFoodSearchText(`${row.nombre} ${row.marca ?? ''}`);
    return tokens.every(token => name.includes(token));
  }).map(row => correctedFood(row));
}
