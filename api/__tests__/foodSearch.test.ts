import { afterEach, describe, expect, it, vi } from 'vitest';
import handler from '../food-search';
import type { VercelRequest, VercelResponse } from '../_lib/types';
import { lookupOpenFoodFactsBarcode, searchOpenFoodFacts } from '../../src/lib/openFoodFacts';

function responseRecorder() {
  const response: VercelResponse = {
    setHeader: vi.fn(), status: vi.fn(() => response), json: vi.fn(() => response), end: vi.fn(() => response),
  };
  return response;
}

afterEach(() => vi.unstubAllGlobals());

describe('Búsqueda de supermercado', () => {
  it('conserva la identidad de una ficha incompleta al buscar por código exacto', async () => {
    const product = { code: '7701101361344', product_name: 'Butifarra Zenú', product_quantity_unit: 'g' };
    const fetchMock = vi.fn(async (url: string) => {
      expect(url).toContain('https://world.openfoodfacts.org/api/v3/product/7701101361344?');
      return Response.json({ product });
    });
    vi.stubGlobal('fetch', fetchMock);
    const response = responseRecorder();
    await handler({ method: 'GET', query: { barcode: product.code } } as VercelRequest, response);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(response.json).toHaveBeenCalledWith({ product });

    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ product })));
    await expect(lookupOpenFoodFactsBarcode(product.code)).resolves.toEqual({ nombre: 'Butifarra Zenú', marca: '', unidad: 'gr', food: undefined });
  });

  it('devuelve los macros del código consultado y rechaza el código mal formado', async () => {
    const product = { code: '7701101359433', product_name: 'Lasaña Mixta', nutriments: {
      'energy-kcal_100g': 150, proteins_100g: 9.1, carbohydrates_100g: 15.3, fat_100g: 5.9,
    } };
    const fetchMock = vi.fn(async () => Response.json({ product }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(lookupOpenFoodFactsBarcode(product.code)).resolves.toMatchObject({ food: { codigoBarras: product.code, caloriasBase: 150 } });
    const response = responseRecorder();
    await handler({ method: 'GET', query: { barcode: '07701101361345' } } as VercelRequest, response);
    expect(response.status).toHaveBeenCalledWith(400);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('distingue una ficha sin unidad ni cifras de otra con nutrientes parciales y ceros declarados', async () => {
    const product = { code: '7702354960315', product_name: 'VIVE 100%', brands: 'Vive 100' };
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ product })));
    await expect(lookupOpenFoodFactsBarcode(product.code)).resolves.toEqual({
      nombre: 'VIVE 100%', marca: 'Vive 100', unidad: undefined, food: undefined,
    });
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ product: { ...product, serving_size: '1 vaso (240 ml)',
      nutriments: { 'energy-kcal_100g': 20, carbohydrates_100g: 5, fat_100g: 0, proteins_serving: 0 },
    } })));
    await expect(lookupOpenFoodFactsBarcode(product.code)).resolves.toMatchObject({ unidad: 'ml', food: undefined,
      nutrition: { cantidad_base: '100', calorias: '20', carbohidratos: '5', grasa: '0', proteina: '' },
    });
  });

  it('solo ofrece una porción cuando el catálogo da una cantidad compatible con la tabla', async () => {
    const product = { code: '0070847038764', product_name: 'Monster Energy Mango Loco', nutrition_data_per: '100ml',
      quantity: '500 ml', nutriments: { 'energy-kcal_100g': 90, proteins_100g: 0, carbohydrates_100g: 22, fat_100g: 0 } };
    const lookup = async (fields: Record<string, unknown>) => {
      vi.stubGlobal('fetch', vi.fn(async () => Response.json({ product: { ...product, ...fields } })));
      return (await lookupOpenFoodFactsBarcode(product.code))?.food;
    };
    const serving = await lookup({ serving_quantity: '200', serving_quantity_unit: 'ml', serving_size: '1 portion (200 ml)' });
    expect(serving).toMatchObject({ unidad: 'ml', cantidadBase: 100, cantidadPorcion: 200, caloriasBase: 90, proteinaBase: 0 });
    expect((await lookup({ serving_size: '1 vaso (125,5 ml)' }))?.cantidadPorcion).toBe(125.5);
    expect((await lookup({ serving_quantity: 200, serving_quantity_unit: 'g' }))?.cantidadPorcion).toBeUndefined();
    expect((await lookup({ serving_size: '2 x 100 ml' }))?.cantidadPorcion).toBeUndefined();
    expect((await lookup({}))?.cantidadPorcion).toBeUndefined();
  });

  it('mapea los cuatro nutrientes declarados por porción y convierte litros a mililitros', async () => {
    const product = { code: '7702354960315', product_name: 'Bebida de prueba', nutrition_data_per: 'serving',
      serving_size: '1 vaso (0,24 l)', nutriments: { 'energy-kcal': '48', proteins: 0, carbohydrates: '12', fat: 0 } };
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ product })));
    await expect(lookupOpenFoodFactsBarcode(product.code)).resolves.toMatchObject({ food: {
      cantidadBase: 240, cantidadPorcion: 240, unidad: 'ml', caloriasBase: 48, proteinaBase: 0, carbohidratosBase: 12, grasaBase: 0,
    } });
  });

  it('recupera coincidencias sin tilde y descarta fichas parciales de la misma marca', async () => {
    const base = { code: '7701101359433', product_name: 'Lasaña Mixta', brands: ['Zenú'] };
    const complete = { ...base, nutriments: { 'energy-kcal_100g': 150, proteins_100g: 9.06, carbohydrates_100g: 15.3, fat_100g: 5.94 } };
    const partial = { code: 'other', product_name: 'Pizza', nutriments: { 'energy-kcal_100g': 228, proteins_100g: 9.7 } };
    const seen: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const query = new URL(url).searchParams.get('q')!;
      seen.push(query);
      return Response.json({ hits: query === 'zenú' ? [base, partial] : [complete, partial, complete] });
    }));

    const response = responseRecorder();
    await handler({ method: 'GET', query: { q: 'Zenú' } } as VercelRequest, response);
    expect(seen).toEqual(['zenú', 'zenu']);
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith({ products: [complete] });
  });

  it('usa el catálogo alternativo cuando solo hay fichas parciales y conserva los ceros declarados', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/api/food-search')) return new Response(null, { status: 503 });
      if (url.includes('search.openfoodfacts.org')) {
        return Response.json({ hits: [{ product_name: 'Por porción', nutriments: { proteins: 12, fat: 4, carbohydrates: 1, 'energy-kcal': 88 } }] });
      }
      return Response.json({ products: [
        { code: '001', product_name: 'Agua', nutriments: { 'energy-kcal_100g': 0, proteins_100g: 0, carbohydrates_100g: '0', fat_100g: 0 } },
        { code: '002', product_name: 'Producto envasado', nutriments: { energy_100g: 418.4, proteins_100g: 10, carbohydrates_100g: 15, fat_100g: 0 } },
        { code: '003', product_name: 'Registro parcial', nutriments: { energy_100g: 515, proteins_100g: null, carbohydrates_100g: '', fat_100g: 0 } },
      ] });
    }));

    const foods = await searchOpenFoodFacts('Test');
    expect(foods).toHaveLength(2);
    expect(foods[0]).toMatchObject({ codigoBarras: '001', caloriasBase: 0, carbohidratosBase: 0, unidad: 'ml' });
    expect(foods[1]).toMatchObject({ codigoBarras: '002', caloriasBase: 100, proteinaBase: 10, grasaBase: 0 });
  });
});
