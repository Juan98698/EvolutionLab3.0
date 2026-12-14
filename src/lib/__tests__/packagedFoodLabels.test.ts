import { describe, expect, it } from 'vitest';
import { BASE_FOOD_CATALOG, PENDING_FOOD_CATALOG } from '../../data/foodCatalog';
import { PACKAGED_FOOD_LABELS } from '../../data/packagedFoodLabels';
import { normalizeFoodBarcode } from '../foodBarcode';
import { findFoodByBarcode, hasBarcodeNutrition, searchPackagedFoods } from '../sharedFoodCatalog';
import { validateSharedLabel } from '../nutritionLabel';
import { getFoodGramsPerUnit } from '../foodUnitPortion';
import { calculateEquivalentPortion, calculatePortionMacros, changeMealFoodMeasure, recalculateFoodItemMacros } from '../nutritionEngine';
import type { MealFoodItem } from '../../types/nutrition.types';
import { getFoodCatalogReviewReason } from '../foodCatalogQuality';

describe('Integridad del catálogo nutricional', () => {
  it('publica referencias con unidad, cantidad y macros explícitos', () => {
    for (const food of BASE_FOOD_CATALOG) {
      expect(getFoodCatalogReviewReason(food), food.nombre).toBeUndefined();
    }
  });

  it('ofrece todos los aceites genéricos por volumen, incluidas las fichas antes mal clasificadas', () => {
    const oils = BASE_FOOD_CATALOG.filter(food => !food.codigoBarras && /^Aceite\b/i.test(food.nombre));
    expect(oils).toHaveLength(26);
    for (const oil of oils) {
      expect(oil).toMatchObject({ subgrupo: 'Aceites', unidad: 'ml', cantidadBase: 100, carbohidratosBase: 0 });
      expect(oil.grasaBase).toBeGreaterThan(89);
      expect(oil.grasaBase).toBeLessThan(94);
      expect(oil.caloriasBase).toBeGreaterThan(790);
      expect(oil.caloriasBase).toBeLessThan(840);
      expect(oil.cantidadPorcion).toBeGreaterThan(0);
    }
  });

  it('marca un campo ausente como pendiente aunque otros campos sean cero válidos', () => {
    const sesame = BASE_FOOD_CATALOG.find(food => food.id === 'evo_food_0550')!;
    expect(getFoodCatalogReviewReason({ ...sesame, grasaBase: Number.NaN })).toBeDefined();
    expect(getFoodCatalogReviewReason(sesame)).toBeUndefined();
  });

  it('publica el atún en aceite de soya con la porción escurrida de su etiqueta', () => {
    const tuna = BASE_FOOD_CATALOG.find(food => food.id === 'evo_food_0464')!;
    expect(tuna).toMatchObject({
      marca: 'Chicken of the Sea', unidad: 'gr', cantidadBase: 113, cantidadPorcion: 113,
      caloriasBase: 140, proteinaBase: 23, carbohidratosBase: 0, grasaBase: 5,
    });
    expect(PENDING_FOOD_CATALOG.some(food => food.id === tuna.id)).toBe(false);
    expect(calculatePortionMacros(tuna, 100)).toEqual({
      calorias: 124, proteina: 20.4, carbohidratos: 0, grasa: 4.4,
    });
  });
});

describe('Catálogo de etiquetas verificadas', () => {
  it('tiene un GTIN único y una porción con valores válidos para cada presentación', () => {
    const codes = new Set<string>();
    for (const label of PACKAGED_FOOD_LABELS) {
      const code = normalizeFoodBarcode(label.codigoBarras);
      if (!code) throw new Error(`Código inválido para ${label.nombre}`);
      expect(codes.has(code), label.nombre).toBe(false);
      codes.add(code);
      expect(hasBarcodeNutrition({ ...label, id: code }), label.nombre).toBe(true);
      expect(() => validateSharedLabel(label.codigoBarras, {
        nombre: label.nombre, marca: label.marca, grupo: label.grupo,
        unidad: label.unidad === 'ml' ? 'ml' : 'gr', cantidad_base: String(label.cantidadBase),
        cantidadPorcion: String(label.cantidadPorcion), calorias: String(label.caloriasBase),
        proteina: String(label.proteinaBase), carbohidratos: String(label.carbohidratosBase), grasa: String(label.grasaBase),
      }), label.nombre).not.toThrow();
    }
  });

  it('expone una sola ficha en el catálogo general con el mismo identificador y porción que el escáner', async () => {
    for (const label of PACKAGED_FOOD_LABELS) {
      const { food } = await findFoodByBarcode(label.codigoBarras, [], false);
      expect(food, label.nombre).toBeDefined();
      const catalogMatches = BASE_FOOD_CATALOG.filter(item => item.codigoBarras === food?.codigoBarras);
      expect(catalogMatches, label.nombre).toHaveLength(1);
      expect(catalogMatches[0], label.nombre).toBe(food);
    }
  });

  it('encuentra las marcas por texto, con o sin tildes', () => {
    for (const [term, brand] of [['Colanta', 'Colanta'], ['zenu', 'Zenú'], ['nestle', 'Nestlé'], ['Alpina', 'Alpina'], ['Latti', 'Latti'], ['Tosh', 'Tosh'], ['natri', 'Natri']]) {
      expect(searchPackagedFoods(term)).not.toHaveLength(0);
      expect(searchPackagedFoods(term).every(food => food.marca === brand)).toBe(true);
    }
  });

  it.each([
    ['7700304886708', 4, 28],   // Natri: tostadas multicereal
    ['7701101270332', 2, 36],   // Zenú: mortadela de pollo de 450 g
    ['7701101270158', 2, 35],   // Zenú: la presentación de 250 g pesa distinto
    ['7702025148578', 3, 25],   // Tosh: galletas de ajonjolí
    ['7702024086185', 2, 25],   // Nestlé: Mini Cocosette
    ['7702129020350', 1, 30],   // Colanta: queso mozzarella
    ['7702129014205', 1, 30],   // Colanta: quesito al vacío de 200 g
    ['7700304243495', 2, 32],   // Horneaditos: tostadas integrales
    ['7700304579181', 2, 33],   // Latti: mozzarella tajado
    ['7700304759651', 1.5, 30], // Latti: mozzarella de búfala
    ['7702001173266', 1, 30],   // Alpina: quesito
  ])('resuelve las unidades y gramos de la etiqueta al escanear %s', async (barcode, pieces, grams) => {
    const { food } = await findFoodByBarcode(barcode, [], false);
    expect(food).toMatchObject({ unidadesPorcion: pieces, cantidadPorcion: grams, unidad: 'gr' });
    expect(getFoodGramsPerUnit(food!)).toBeCloseTo(grams / pieces);
    // Las fichas personales guardadas antes del cambio recuperan la equivalencia por código.
    const { food: saved } = await findFoodByBarcode(barcode, [{ ...food!, id: 'personal', unidadesPorcion: undefined }], false);
    expect(saved).toMatchObject({ id: 'personal', unidadesPorcion: pieces, cantidadPorcion: grams });
  });

  it('usa las calorías y macros impresos en la porción de las fichas revisadas', async () => {
    const { food: toast } = await findFoodByBarcode('7700304243495', [], false);
    expect(toast).toMatchObject({ cantidadBase: 32, cantidadPorcion: 32, caloriasBase: 120,
      proteinaBase: 4.2, carbohidratosBase: 21, grasaBase: 2.4 });
    const { food: tuna } = await findFoodByBarcode('7700304664917', [], false);
    expect(tuna).toMatchObject({ cantidadBase: 60, cantidadPorcion: 60, caloriasBase: 102,
      proteinaBase: 17, carbohidratosBase: 0.7, grasaBase: 3.5 });
    expect(PACKAGED_FOOD_LABELS.some(food => food.codigoBarras === '7702129014250')).toBe(false);
  });

  it('resuelve los envases auditados de Bimbo y Doria sin sustituir los datos de las fichas antiguas', async () => {
    const { food: bread } = await findFoodByBarcode('7705326073365', [], false);
    const { food: spaghetti } = await findFoodByBarcode('7702085013021', [], false);
    expect(bread).toMatchObject({ unidad: 'gr', cantidadBase: 28, cantidadPorcion: 28, unidadesPorcion: 1,
      caloriasBase: 72, proteinaBase: 3.4, carbohidratosBase: 14, grasaBase: 0.8 });
    expect(spaghetti).toMatchObject({ unidad: 'gr', cantidadBase: 80, cantidadPorcion: 80,
      caloriasBase: 280, proteinaBase: 11, carbohidratosBase: 59, grasaBase: 0 });
    expect(PENDING_FOOD_CATALOG.find(item => item.id === 'evo_custom_0016')).toMatchObject({ caloriasBase: 69 });
    expect(PENDING_FOOD_CATALOG.find(item => item.id === 'evo_custom_0022')).toMatchObject({ caloriasBase: 280 });
    expect(BASE_FOOD_CATALOG.some(item => item.id === 'evo_custom_0016' || item.id === 'evo_custom_0022')).toBe(false);
  });

  it('conserva los macros al reabrir y convertir una cantidad guardada en unidades', async () => {
    const { food } = await findFoodByBarcode('7700304886708', [], false);
    const original: MealFoodItem = {
      ...food!, id: 'meal-toast', foodId: food!.id, cantidad: 28,
      ...calculatePortionMacros(food!, 28),
    };
    const units = changeMealFoodMeasure(original, 'u');
    expect(units).toMatchObject({ cantidad: 4, cantidadBase: 4, unidad: 'u', gramosPorUnidad: 7, calorias: 106 });
    const reopened: MealFoodItem = JSON.parse(JSON.stringify(units));
    const edited = recalculateFoodItemMacros(reopened, 2);
    expect(edited).toMatchObject({ cantidad: 2, unidad: 'u', calorias: 53, carbohidratos: 11.5 });
    expect(changeMealFoodMeasure(edited, 'gr')).toMatchObject({ cantidad: 14, cantidadBase: 28, calorias: 53 });
  });

  it('usa el mismo peso para calcular equivalencias del plan en gramos y en unidades', async () => {
    const { food } = await findFoodByBarcode('7702001163946', [], false);
    const grams: MealFoodItem = {
      ...food!, id: 'meal-yogurt', foodId: food!.id, cantidad: 450,
      ...calculatePortionMacros(food!, 450),
    };
    const units = changeMealFoodMeasure(grams, 'u');
    const candidate = { ...food!, id: 'yogurt-equivalent' };
    expect(calculateEquivalentPortion(units, candidate)).toMatchObject({ cantidad: 450, unidad: 'gr' });
    expect(calculateEquivalentPortion(units, candidate)).toEqual(calculateEquivalentPortion(grams, candidate));
  });

  it('resuelve el código del sobre y el de la bolsa con los macros de sus etiquetas', async () => {
    const sachet = await findFoodByBarcode('7702129005227', [], false);
    const bag = await findFoodByBarcode('07702129005173', [], false);
    expect(sachet.food).toMatchObject({ cantidadPorcion: 25, carbohidratosBase: 9.9, grasaBase: 7 });
    expect(bag.food).toMatchObject({ cantidadPorcion: 25, carbohidratosBase: 10, grasaBase: 6.9 });
  });

  it.each([
    ['7700304822867', 94, 6, 9.5, 3.5],
    ['7700304666638', 89, 6.2, 9.1, 3.1],
    ['7700304315994', 118, 6.6, 8.5, 6.4],
    ['7700304163984', 118, 6, 9.7, 6.2],
  ])('mantiene la porción y los macros propios del envase de leche Latti %s', async (code, kcal, protein, carbs, fat) => {
    const { food } = await findFoodByBarcode(code, [], false);
    expect(food).toMatchObject({
      unidad: 'ml', cantidadBase: 200, cantidadPorcion: 200,
      caloriasBase: kcal, proteinaBase: protein, carbohidratosBase: carbs, grasaBase: fat,
    });
  });

  it.each([
    ['7701101361580', 56, 195, 4.7, 16, 12],
    ['7701101361573', 44, 161, 3, 15, 9.9],
    ['7702024086185', 25, 124, 1, 17, 5.8],
    ['7702024381358', 23, 114, 0.9, 16, 5.3],
    ['7501058617453', 30, 113, 2, 25, 0.8],
    ['7506475117692', 30, 114, 2.2, 25, 0.9],
    ['7700304886708', 28, 106, 2.5, 23, 0.5],
    ['7700304070107', 28, 101, 1.5, 24, 0],
    ['7700304535392', 30, 120, 6.5, 15, 4.9],
    ['7700304141760', 30, 166, 5.7, 10, 12],
  ])('respeta la porción y la tabla del envase exacto %s aunque las presentaciones se parezcan', async (code, serving, kcal, protein, carbs, fat) => {
    const { food } = await findFoodByBarcode(code, [], false);
    expect(food).toMatchObject({
      codigoBarras: normalizeFoodBarcode(code), unidad: 'gr', cantidadBase: serving, cantidadPorcion: serving,
      caloriasBase: kcal, proteinaBase: protein, carbohidratosBase: carbs, grasaBase: fat,
    });
  });

  it.each([
    ['7700304263141', 'ml', 200, 123, 5, 21, 2.1],
    ['7700304034857', 'gr', 150, 123, 4.7, 20, 2.7],
    ['7700304405930', 'gr', 38, 100, 8.1, 2.6, 6.4],
    ['7700304159482', 'gr', 30, 88, 5.9, 1.5, 6.5],
    ['7702001043934', 'gr', 150, 117, 3.9, 18, 3.3],
    ['7702001044115', 'gr', 200, 162, 5, 26, 4.2],
    ['7700304356058', 'ml', 250, 157, 16, 15, 3.7],
    ['7700304843251', 'ml', 250, 157, 16, 15, 3.7],
    ['7700304366033', 'gr', 30, 129, 18, 9.2, 2.1],
    ['7700304927098', 'ml', 10, 90, 0, 0, 10],
    ['7700304666232', 'gr', 20, 15, 0.1, 4.4, 0],
    ['7700304708017', 'gr', 30, 134, 7.6, 6.8, 9.3],
    ['7700304916238', 'ml', 5, 0.12, 0, 0.03, 0],
    ['7700304705184', 'gr', 29, 103, 1.9, 20, 2],
    ['7700304885756', 'gr', 29, 103, 1.9, 20, 2],
    ['7700304451296', 'gr', 25, 126, 0.7, 16, 6.8],
    ['7700304171033', 'gr', 30, 153, 0.8, 20, 8],
    ['7700304499601', 'gr', 50, 167, 3.5, 23, 7],
    ['7700304933532', 'gr', 50, 178, 3.6, 22, 8.5],
    ['7700304771646', 'gr', 36, 135, 4, 31, 0],
    ['7700304025749', 'gr', 25, 109, 3.5, 18, 3],
    ['7700304373086', 'gr', 25, 110, 3.3, 18, 3.3],
    ['7700304863518', 'ml', 200, 0, 0, 0, 0],
    ['7700304345342', 'gr', 30, 71, 3.3, 17, 2],
    ['7700304007035', 'gr', 25, 124, 5, 9.9, 8.6],
    ['7700304963409', 'ml', 200, 0, 0, 3.2, 0],
    ['7700304362318', 'ml', 200, 0, 0, 3, 0],
  ])('conserva la unidad, la porción y los macros declarados en el envase %s', async (code, unit, serving, kcal, protein, carbs, fat) => {
    const { food } = await findFoodByBarcode(code, [], false);
    expect(food).toMatchObject({
      codigoBarras: normalizeFoodBarcode(code), unidad: unit, cantidadBase: serving, cantidadPorcion: serving,
      caloriasBase: kcal, proteinaBase: protein, carbohidratosBase: carbs, grasaBase: fat,
    });
  });
});
