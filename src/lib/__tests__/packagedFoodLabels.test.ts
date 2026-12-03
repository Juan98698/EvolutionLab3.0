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

  it('encuentra las seis marcas por texto, con o sin tildes', () => {
    for (const [term, brand] of [['Colanta', 'Colanta'], ['zenu', 'Zenú'], ['nestle', 'Nestlé'], ['Alpina', 'Alpina'], ['Latti', 'Latti'], ['Tosh', 'Tosh']]) {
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
});
