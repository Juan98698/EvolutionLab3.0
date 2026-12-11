import type { FoodItem } from '../types/nutrition.types';
import { supabase } from './supabaseClient';

export const FOOD_REPORT_TYPES = {
  nombre: 'Nombre del alimento',
  macros: 'Calorías o macros',
  porcion: 'Tamaño de porción',
  unidad: 'Unidad de medida',
} as const;

export type FoodReportType = keyof typeof FOOD_REPORT_TYPES;

export type FoodSnapshot = Pick<FoodItem, 'nombre' | 'marca' | 'codigoBarras' | 'fuente' | 'unidad' | 'cantidadBase'
  | 'cantidadPorcion' | 'unidadesPorcion' | 'cucharasPorcion' | 'caloriasBase' | 'proteinaBase' | 'carbohidratosBase' | 'grasaBase'>
  & { grupo?: FoodItem['grupo'] };

export interface FoodCatalogReport {
  id: string;
  alimento_id: string;
  autor_id?: string | null;
  tipo: FoodReportType;
  detalle: string;
  ficha: FoodSnapshot;
  creado_at: string;
  revisado: boolean;
}

const TABLE = 'reportes_alimentos';

export async function reportCatalogFood(food: FoodItem, type: FoodReportType, details: string) {
  const { nombre, marca, grupo, codigoBarras, fuente, unidad, cantidadBase, cantidadPorcion, unidadesPorcion, cucharasPorcion,
    caloriasBase, proteinaBase, carbohidratosBase, grasaBase } = food;
  const { error } = await supabase.from(TABLE).insert({
    alimento_id: food.esPersonalizado ? `personal_${food.id}` : String(food.id),
    tipo: type,
    detalle: details.trim(),
    ficha: { nombre, marca, grupo, codigoBarras, fuente, unidad, cantidadBase, cantidadPorcion, unidadesPorcion, cucharasPorcion,
      caloriasBase, proteinaBase, carbohidratosBase, grasaBase },
  });
  if (error?.code === '23505') return 'duplicate';
  if (error) throw error;
  return 'sent';
}

export async function getFoodCatalogReports(reviewed: boolean, page: number, pageSize: number) {
  const { data, error } = await supabase.from(TABLE)
    .select('id, alimento_id, autor_id, tipo, detalle, ficha, creado_at, revisado')
    .eq('revisado', reviewed).order('creado_at', { ascending: false }).order('id')
    .range(page * pageSize, (page + 1) * pageSize)
    .overrideTypes<FoodCatalogReport[], { merge: false }>();
  if (error) throw error;
  return data ?? [];
}

export async function markFoodCatalogReportReviewed(id: string) {
  const { data, error } = await supabase.from(TABLE).update({ revisado: true }).eq('id', id)
    .select('id').single();
  if (error || !data) throw error ?? new Error('No se pudo marcar el reporte como revisado.');
}
