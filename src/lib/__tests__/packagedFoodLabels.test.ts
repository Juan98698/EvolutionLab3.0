import { describe, expect, it } from 'vitest';
import { BASE_FOOD_CATALOG } from '../../data/foodCatalog';
import { PACKAGED_FOOD_LABELS } from '../../data/packagedFoodLabels';
import { normalizeFoodBarcode } from '../foodBarcode';
import { findFoodByBarcode, hasBarcodeNutrition, searchPackagedFoods } from '../sharedFoodCatalog';
import { validateSharedLabel } from '../nutritionLabel';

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
