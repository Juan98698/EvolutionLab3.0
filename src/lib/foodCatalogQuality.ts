import type { FoodItem } from '../types/nutrition.types';

const confirmedZeroIds = new Set([
  'evo_custom_0039', // Agua simple.
  'evo_food_1189', // Sal de mesa.
  'evo_food_1190', // Sal.
  'evo_food_1691', // Creatina monohidrato pura, medida en gramos.
]);

export function getFoodCatalogReviewReason(food: FoodItem): string | undefined {
  if (food.correccionCatalogoVersion) return undefined;
  const id = String(food.id);
  if (id === 'evo_food_1549') return 'Falta confirmar a cuántos gramos equivale la medida.';
  if (id === 'evo_food_1376') return 'Falta identificar el producto y confirmar su composición.';
  if (id === 'evo_custom_0002') return 'La etiqueta indica otra porción. Busca las tostadas integrales Horneaditos de 150 g.';
  if (id === 'evo_custom_0029') return 'Falta identificar la presentación exacta. Busca el atún Carlo Forte por el código de la lata.';
  if (/^evo_(food|custom)_/.test(id) && !confirmedZeroIds.has(id)
    && [food.caloriasBase, food.proteinaBase, food.carbohidratosBase, food.grasaBase].every(value => value === 0)) {
    return 'Falta verificar la información nutricional de esta ficha.';
  }
  return undefined;
}
