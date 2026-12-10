import { getVerifiedPackagedFood } from '../data/packagedFoodLabels';
import type { FoodItem, MealFoodItem } from '../types/nutrition.types';

export type FoodMeasurement = 'u' | 'gr';

const amountFormat = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 3, useGrouping: false });

export function getFoodGramsPerUnit(food: Partial<FoodItem>): number | undefined {
  const { cantidadPorcion: grams, unidadesPorcion: pieces } = food;
  if (food.unidad === 'gr' && grams && Number.isFinite(grams) && grams > 0
    && pieces && Number.isFinite(pieces) && pieces > 0) return grams / pieces;
  return undefined;
}

export function withVerifiedFoodUnits(food: FoodItem): FoodItem {
  if (food.correccionCatalogoVersion || food.unidad !== 'gr' || getFoodGramsPerUnit(food)) return food;
  const label = getVerifiedPackagedFood(food.codigoBarras);
  if (!label || !getFoodGramsPerUnit(label)) return food;
  if (food.cantidadPorcion && food.cantidadPorcion !== label.cantidadPorcion) return food;
  return { ...food, cantidadPorcion: label.cantidadPorcion, unidadesPorcion: label.unidadesPorcion };
}

export function getMealFoodGramsPerUnit(food: MealFoodItem): number | undefined {
  if (food.unidad !== 'gr' && food.unidad !== 'u') return undefined;
  if (food.gramosPorUnidad && Number.isFinite(food.gramosPorUnidad) && food.gramosPorUnidad > 0) {
    return food.gramosPorUnidad;
  }
  const id = String(food.foodId);
  if (food.unidad === 'gr' && id.startsWith('label_')) {
    const label = getVerifiedPackagedFood(id.slice('label_'.length));
    if (label) return getFoodGramsPerUnit(label);
  }
  return undefined;
}

export function convertFoodAmount(amount: number, to: FoodMeasurement, gramsPerUnit: number): number {
  const converted = to === 'u' ? amount / gramsPerUnit : amount * gramsPerUnit;
  return Number(converted.toPrecision(12));
}

export function formatFoodUnitServing(pieces: number, grams: number): string {
  return `${amountFormat.format(pieces)} ${pieces === 1 ? 'unidad' : 'unidades'} (${amountFormat.format(grams)} g)`;
}
