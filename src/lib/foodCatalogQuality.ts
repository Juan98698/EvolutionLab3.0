import type { FoodItem } from '../types/nutrition.types';

const confirmedZeroIds = new Set([
  'evo_custom_0039', // Agua simple.
  'evo_food_1189', // Sal de mesa.
  'evo_food_1190', // Sal.
  'evo_food_1691', // Creatina monohidrato pura, medida en gramos.
]);

export function getFoodCatalogReviewReason(food: FoodItem): string | undefined {
  const nutrition = [food.caloriasBase, food.proteinaBase, food.carbohidratosBase, food.grasaBase];
  if (nutrition.some(value => !Number.isFinite(value) || value < 0)) {
    return 'Faltan cifras válidas de calorías o macronutrientes.';
  }
  if (!Number.isFinite(food.cantidadBase) || food.cantidadBase <= 0 || !food.unidad?.trim()) {
    return 'Falta una cantidad y unidad de referencia válidas.';
  }
  if (food.correccionCatalogoVersion) return undefined;
  const id = String(food.id);
  if (id === 'evo_food_0464') return 'La energía publicada no coincide con la composición. Busca atún enlatado en aceite o usa la etiqueta de tu envase.';
  if (id === 'evo_food_1549') return 'Falta confirmar a cuántos gramos equivale la medida.';
  if (id === 'evo_food_1376') return 'Falta identificar el producto y confirmar su composición.';
  if (id === 'evo_custom_0002') return 'La etiqueta indica otra porción. Busca las tostadas integrales Horneaditos de 150 g.';
  if (id === 'evo_custom_0016') return 'Falta identificar el envase de esta ficha. Busca el pan 100% integral Bimbo de 650 g por su código de barras.';
  if (id === 'evo_custom_0022') return 'Falta identificar el envase de esta ficha. Busca el espagueti clásico Doria de 500 g por su código de barras.';
  if (id === 'evo_custom_0029') return 'Falta identificar la presentación exacta. Busca el atún Carlo Forte por el código de la lata.';
  if (/^evo_(food|custom)_/.test(id) && !confirmedZeroIds.has(id) && nutrition.every(value => value === 0)) {
    return 'Falta verificar la información nutricional de esta ficha.';
  }
  return undefined;
}
