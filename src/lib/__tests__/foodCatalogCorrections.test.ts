import { afterEach, expect, it, vi } from 'vitest';
import { foodCorrectionKey, searchCorrectedFoods, withFoodCatalogCorrection, type FoodCatalogCorrection } from '../foodCatalogCorrections';
import { findFoodByBarcode, mergeSupermarketFoods } from '../sharedFoodCatalog';
import { withVerifiedFoodUnits } from '../foodUnitPortion';
import { getVerifiedPackagedFood } from '../../data/packagedFoodLabels';
import { lookupOpenFoodFactsBarcode } from '../openFoodFacts';

const query = vi.hoisted(() => ({ from: vi.fn(), maybeSingle: vi.fn() }));
vi.mock('../supabaseClient', () => ({ supabase: query }));
vi.mock('../openFoodFacts', async importOriginal => ({
  ...await importOriginal<typeof import('../openFoodFacts')>(),
  lookupOpenFoodFactsBarcode: vi.fn(),
}));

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

const barcode = '7701234567897';
const sharedLabel = {
  codigo_barras: `0${barcode}`, nombre: 'Avena compartida', marca: '', grupo: 'Bebidas y Varios',
  unidad: 'ml', cantidad_base: 100, cantidad_porcion: 250, calorias: 68, proteina: 3, carbohidratos: 10, grasa: 2,
};

function pendingCorrection() {
  let resolve!: (correction: FoodCatalogCorrection | null) => void;
  const promise = new Promise<FoodCatalogCorrection | null>(finish => { resolve = finish; });
  return { promise, resolve };
}

function mockBarcodeCatalog(rows: object[], correction: Promise<FoodCatalogCorrection | null>) {
  query.from.mockImplementation((table: string) => ({ select: () => ({ eq: () => table === 'correcciones_alimentos'
    ? { maybeSingle: () => ({ overrideTypes: async () => ({ data: await correction, error: null }) }) }
    : { order: () => ({ limit: () => ({ overrideTypes: async () => ({ data: rows, error: null }) }) }) },
  }) }));
}

it('consulta el catálogo compartido en paralelo y abre una ficha verificada sin consultar fuentes externas', async () => {
  const correction = pendingCorrection();
  mockBarcodeCatalog([sharedLabel], correction.promise);
  const pending = findFoodByBarcode(barcode);
  expect(query.from).toHaveBeenCalledWith('alimentos_compartidos');
  expect(query.from).toHaveBeenCalledWith('correcciones_alimentos');
  correction.resolve(null);
  const { food } = await pending;
  expect(food).toMatchObject({ nombre: sharedLabel.nombre, unidad: 'ml', cantidadPorcion: 250, caloriasBase: 68 });
  expect(lookupOpenFoodFactsBarcode).not.toHaveBeenCalled();
});

it('aplica una corrección posterior a la ficha compartida antes de ofrecerla al entrenador', async () => {
  const correction = pendingCorrection();
  mockBarcodeCatalog([sharedLabel], correction.promise);
  const pending = findFoodByBarcode(barcode);
  correction.resolve({ ...sharedLabel, clave: sharedLabel.codigo_barras, alimento_id: `shared_${sharedLabel.codigo_barras}`,
    grupo: 'Bebidas y Varios', version: 3, unidad: 'gr', nombre: 'Avena corregida', calorias: 72,
    cantidad_porcion: 40, unidades_porcion: 2, cucharas_porcion: null });
  const { food } = await pending;
  expect(food).toMatchObject({ nombre: 'Avena corregida', unidad: 'gr', cantidadPorcion: 40, unidadesPorcion: 2,
    caloriasBase: 72, correccionCatalogoVersion: 3 });
  expect(lookupOpenFoodFactsBarcode).not.toHaveBeenCalled();
});

it('consulta fuentes externas cuando falta la porción y conserva la ficha utilizable si la fuente falla', async () => {
  mockBarcodeCatalog([{ ...sharedLabel, cantidad_porcion: null }], Promise.resolve(null));
  const onExternalLookup = vi.fn();
  vi.mocked(lookupOpenFoodFactsBarcode).mockRejectedValue(new Error('Unavailable'));
  const match = await findFoodByBarcode(barcode, [], true, onExternalLookup);
  expect(lookupOpenFoodFactsBarcode).toHaveBeenCalledExactlyOnceWith(barcode);
  expect(onExternalLookup).toHaveBeenCalledTimes(1);
  expect(match).toMatchObject({ food: { nombre: sharedLabel.nombre, caloriasBase: 68 }, lookupFailed: true });
  expect(match.food?.cantidadPorcion).toBeUndefined();
});
