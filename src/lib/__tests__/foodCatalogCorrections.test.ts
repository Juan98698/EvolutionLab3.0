import { afterEach, expect, it, vi } from 'vitest';
import { foodCorrectionKey, searchCorrectedFoods, withFoodCatalogCorrection, type FoodCatalogCorrection } from '../foodCatalogCorrections';
import { findFoodByBarcode, mergeSupermarketFoods } from '../sharedFoodCatalog';
import { withVerifiedFoodUnits } from '../foodUnitPortion';
import { getVerifiedPackagedFood } from '../../data/packagedFoodLabels';

const query = vi.hoisted(() => ({ from: vi.fn(), maybeSingle: vi.fn() }));
vi.mock('../supabaseClient', () => ({ supabase: query }));

afterEach(() => vi.resetAllMocks());

it('prioriza la corrección de un mismo código en búsqueda y escaneo y respeta una equivalencia retirada', async () => {
  const original = getVerifiedPackagedFood('7700304886708')!;
  const row: FoodCatalogCorrection = { clave: '07700304886708', alimento_id: 'shared_07700304886708',
    nombre: original.nombre, marca: 'Natri', grupo: original.grupo, version: 2, unidad: 'gr',
    cantidad_base: 100, cantidad_porcion: 35, unidades_porcion: null, cucharas_porcion: null,
    calorias: 380, proteina: 9, carbohidratos: 83, grasa: 1.6 };
  const map = new Map([[row.clave, row]]);
  expect(foodCorrectionKey('off_7700304886708')).toBe(row.clave);
  expect(searchCorrectedFoods('Natri', map)).toHaveLength(1);
  expect(withFoodCatalogCorrection(original, map)).toMatchObject({ cantidadBase: 100, cantidadPorcion: 35, correccionCatalogoVersion: 2 });
  query.from.mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle: query.maybeSingle }) }) });
  query.maybeSingle.mockReturnValue({ overrideTypes: async () => ({ data: row, error: null }) });
  const { food } = await findFoodByBarcode('7700304886708');
  expect(food).toMatchObject({ id: original.id, cantidadBase: 100, cantidadPorcion: 35, caloriasBase: 380 });
  expect(withVerifiedFoodUnits(food!).unidadesPorcion).toBeUndefined();
  expect(mergeSupermarketFoods([food!], [{ ...original, cucharasPorcion: 1 }])).toEqual([food]);
  expect(withFoodCatalogCorrection(food!, new Map([[row.clave, { ...row, version: 1, calorias: 50 }]]))).toBe(food);
});
