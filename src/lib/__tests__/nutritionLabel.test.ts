import { describe, expect, it } from 'vitest';
import { getPrintedPackagedFoodColumns, getVerifiedPackagedFood } from '../../data/packagedFoodLabels';
import { normalizeFoodBarcode } from '../foodBarcode';
import { applyLabelSuggestion, completeMatchingLabelColumns, EMPTY_LABEL, missingLabelFields, readNutritionLabel, validateSharedLabel } from '../nutritionLabel';

describe('Fichas nutricionales', () => {
  it('valida el dígito de control y unifica UPC-A con EAN-13', () => {
    expect(normalizeFoodBarcode('012345678905')).toBe('00012345678905');
    expect(normalizeFoodBarcode('0 012345678905')).toBe('00012345678905');
    expect(normalizeFoodBarcode('7701101361344')).toBe('07701101361344');
    expect(normalizeFoodBarcode('7701101361345')).toBeNull();
    expect(normalizeFoodBarcode('00000000000000')).toBeNull();
  });

  it('lee solo los valores totales y acepta comas, ceros y kilojulios rotulados', () => {
    const text = `Información nutricional\nPorción de 50 g\nEnergía 418,4 kJ\nGrasas totales 4,5 g 6%\nGrasa saturada 2 g\nCarbohidratos totales 10 g\nAzúcares añadidos 8 g\nProteína 0 g`;
    expect(readNutritionLabel(text)).toEqual({ multipleColumns: false, serving: { cantidad_base: '50', unidad: 'gr' }, values: {
      cantidad_base: '50', unidad: 'gr', calorias: '100', grasa: '4.5', carbohidratos: '10', proteina: '0',
    } });
  });

  it('separa la columna por 100 ml de la porción en gramos y deja vacía la proteína que no figura', () => {
    const text = `Información nutricional\nTamaño de porción: 2 cucharadas (12 g)\nNúmero de porciones por envase: aprox. 18
Calorías (kcal) | Por 100 mL | Por porción\n4.0 | 8.0\nGrasa total 0 g 0 g\nGrasa saturada 0 g 0 g
Carbohidratos totales (9) 1,0 g 2,0 g\nAzúcares totales 0 g 0 g\nSodio 0 mg 0 mg`;
    expect(readNutritionLabel(text)).toEqual({ values: {}, multipleColumns: true, columns: [
      { label: 'Por 100 ml', values: { cantidad_base: '100', unidad: 'ml', calorias: '4', grasa: '0', carbohidratos: '1' } },
      { label: 'Por porción (12 g)', values: { cantidad_base: '12', unidad: 'gr', calorias: '8', grasa: '0', carbohidratos: '2' } },
    ] });
  });

  it('deja sin sugerir una celda cuya columna no puede identificar', () => {
    const reading = readNutritionLabel('Tamaño de porción 50 g\nPor 100 g | Por porción\nGrasa total 8 g 4 g\nProteína 3 g\nCarbohidratos <1 g 2 g');
    expect(reading.values).toEqual({});
    expect(reading.columns?.map(column => column.values)).toEqual([
      { cantidad_base: '100', unidad: 'gr', grasa: '8' },
      { cantidad_base: '50', unidad: 'gr', grasa: '4', carbohidratos: '2' },
    ]);
    expect(readNutritionLabel('Grasa total 8 g').values).toEqual({});
    expect(readNutritionLabel('Por 100 g\nGrasa total 8 g 4 g').values).not.toHaveProperty('grasa');
  });

  it('diferencia la medida de polvo del agua y las dos columnas del producto preparado', () => {
    const text = `Tamaño de porción: 1 cuchara medidora (33g) en 200 mL de agua
Por 100 mL preparados | Por porción preparada
Calorías (kcal) 61 122
Grasa total 0.6 g 1.2 g
Carbohidratos totales 0.9 g 1.8 g
Proteína 13 g 26 g`;
    expect(readNutritionLabel(text).columns).toEqual([
      { label: 'Por 100 ml preparados', values: { cantidad_base: '100', unidad: 'ml', calorias: '61', grasa: '0.6', carbohidratos: '0.9', proteina: '13' } },
      { label: '1 cuchara medidora (33 g)', values: { cantidad_base: '33', unidad: 'gr', calorias: '122', grasa: '1.2', carbohidratos: '1.8', proteina: '26', cucharasPorcion: 1 } },
    ]);
    for (const line of ['1 cuchara medidora en 200 mL de agua', '1 cuchara medidora (339) en 200 mL de aqua']) {
      const unclearServing = text.replace('1 cuchara medidora (33g) en 200 mL de agua', line);
      expect(readNutritionLabel(unclearServing).columns?.[1].values).not.toHaveProperty('cantidad_base');
    }
    const values = readNutritionLabel(text).columns![1].values;
    const draft = { ...EMPTY_LABEL, nombre: 'Suplemento', ...values };
    expect(validateSharedLabel('7701101361344', draft)).toEqual({ codigo_barras: '07701101361344', nombre: 'Suplemento', marca: '', grupo: 'Mis Alimentos',
      unidad: 'gr', cantidad_base: 33, porcion_cucharas: 1, calorias: 122, proteina: 26, carbohidratos: 1.8, grasa: 1.2 });
    expect(() => validateSharedLabel('7701101361344', { ...draft, unidad: 'ml' })).toThrow(/peso de la porción/);
  });

  it('detecta el tamaño propio de la cuchara en etiquetas de una o varias columnas', () => {
    const single = 'Tamaño de porción: 1 cuchara medidora (28 g)\nCalorías 105\nProteína 19 g';
    expect(readNutritionLabel(single).values).toEqual({ cantidad_base: '28', unidad: 'gr', cucharasPorcion: 1, calorias: '105', proteina: '19' });
    const columns = 'Tamaño de porción: 2 cucharas medidoras (42,5 g)\nPor 100 g | Por porción\nCalorías 320 136';
    expect(readNutritionLabel(columns).columns?.[1]).toEqual({ label: '2 cucharas medidoras (42,5 g)',
      values: { cantidad_base: '42.5', unidad: 'gr', cucharasPorcion: 2, calorias: '136' } });
  });

  it('no toma grasas específicas ni carbohidratos netos como el valor total', () => {
    const text = 'Por 100 g\nGrasa polinsaturada 7 g\nGrasa monoinsaturada 2 g\nCarbohidratos netos 10 g';
    expect(readNutritionLabel(text).values).toEqual({ cantidad_base: '100', unidad: 'gr' });
  });

  it('lee Carb. total de un envase y conserva una porción revisada con su base', () => {
    const label = 'Tamaño de porción: 1 vaso (240 ml)\nPor 100 ml | Por porción\nCalorías 20 48\nCarb. total 5 g 12 g\nGrasa total 0 g 0 g\nNo es fuente significativa de proteína.';
    const [base, serving] = readNutritionLabel(label).columns!;
    expect(base.values).toMatchObject({ carbohidratos: '5', grasa: '0' });
    expect(serving).toEqual({ label: 'Por porción (240 ml)', values: {
      cantidad_base: '240', unidad: 'ml', calorias: '48', grasa: '0', carbohidratos: '12',
    } });
    const draft = { ...EMPTY_LABEL, ...base.values, nombre: 'Bebida de prueba', cantidadPorcion: '240' };
    expect(() => validateSharedLabel('7702354960315', draft)).toThrow(/Completa las calorías y los tres macros/);
    expect(validateSharedLabel('7702354960315', { ...draft, proteina: '0' })).toMatchObject({
      cantidad_base: 100, cantidad_porcion: 240, unidad: 'ml', carbohidratos: 5,
    });
  });

  it('solo rescata macros del catálogo cuando la base, la unidad y las cifras comunes coinciden', () => {
    const catalog = { ...EMPTY_LABEL, cantidad_base: '100', unidad: 'ml' as const, calorias: '20', proteina: '0', cantidadPorcion: '240' };
    const photo = { cantidad_base: '100.0', unidad: 'ml' as const, calorias: '20', carbohidratos: '5', grasa: '0' };
    const result = applyLabelSuggestion(photo, catalog);
    expect(result.proteina).toBe('0');
    expect(applyLabelSuggestion({ ...photo, calorias: '21' }, catalog).proteina).toBeUndefined();
    expect(applyLabelSuggestion({ ...photo, cantidad_base: '240' }, catalog).proteina).toBeUndefined();
    expect(applyLabelSuggestion({ ...photo, unidad: 'gr' }, catalog).proteina).toBeUndefined();
    expect(missingLabelFields({ ...catalog, ...result })).toEqual([]);
    expect(missingLabelFields({ ...catalog, ...photo, proteina: '', cantidadPorcion: '' })).toEqual(['tamaño de porción', 'proteína']);
  });

  it('completa la porción y la proteína impresas de Natri con el código exacto y ambas columnas concordantes', () => {
    const code = '7700304886708';
    const food = getVerifiedPackagedFood(code)!;
    const verified = getPrintedPackagedFoodColumns(food, code);
    const photo = readNutritionLabel('Por 100 g | Por porción\nCalorías 379 106\nCarbohidratos totales 83 g 23 g\nGrasa total 1,6 g 0,5 g').columns!;
    const completed = completeMatchingLabelColumns(photo, verified);
    expect(completed?.[0].values).toMatchObject({ cantidad_base: '100', proteina: '8.8' });
    expect(completed?.[1]).toMatchObject({ label: 'Por porción (28 g)', values: { cantidad_base: '28', unidad: 'gr', proteina: '2.5' } });
    expect(getPrintedPackagedFoodColumns(food, '7700304070107')).toBeUndefined();
    expect(getPrintedPackagedFoodColumns({ ...food, correccionCatalogoVersion: 1 }, code)).toBeUndefined();
    expect(completeMatchingLabelColumns([photo[0], { ...photo[1], values: { ...photo[1].values, carbohidratos: '24' } }], verified)).toBeUndefined();
  });

  it('completa la medida impresa de Vive 100 y deja sin cifra la proteína no cuantificada', () => {
    const code = '7702354960315';
    const verified = getPrintedPackagedFoodColumns(getVerifiedPackagedFood(code), code);
    const photo = readNutritionLabel('Por 100 ml | Por porción\nCalorías 20 48\nCarb. total 5 g 12 g\nGrasa total 0 g 0 g').columns!;
    const completed = completeMatchingLabelColumns(photo, verified);
    expect(completed?.[1]).toMatchObject({ label: 'Por porción (240 ml)', values: { cantidad_base: '240', unidad: 'ml' } });
    expect(completed?.[0].values.proteina).toBeUndefined();
    expect(completed?.[1].values.proteina).toBeUndefined();
  });

  it('lee la porción con un defecto en el título y evita atribuir los valores de sodio o fibra a la nota al pie', () => {
    const reading = readNutritionLabel('“Mamaño de porción: 1 unidad (40 g)\nPor 100 g | Por porción\nCalorías (kcal) 346 138\nCarbohidratos totales 89 g 36 g\nFibra dietaria 5,7 g 2,3 g\nSodio 11 mg 4,5 mg\nNo es fuente significativa de grasa total, grasa trans, proteína.');
    expect(reading.columns?.map(column => column.values)).toEqual([
      { cantidad_base: '100', unidad: 'gr', calorias: '346', carbohidratos: '89' },
      { cantidad_base: '40', unidad: 'gr', calorias: '138', carbohidratos: '36' },
    ]);
  });

  it('lee dos bloques de texto corrido con sus propios encabezados, aunque un nutriente quede partido entre líneas', () => {
    const text = `Información Nutricional (100 9): Calorías 183, Grasa total 11 g, Grasa saturada 3,8 g, Carbohidratos totales 8.5 y, Proteína 13 g, Sodio 640 mg.
    Información Nutricional (porción): Tamaño de porción: 2 tajadas (36 9)
    Número de porciones por envase: Aprox. 12 Calorías 66, Grasa
    total 4.0 g, Carbohidratos totales
    3,1 g, Proteína 4.6 g.`;
    expect(readNutritionLabel(text).columns?.map(column => column.values)).toEqual([
      { cantidad_base: '100', unidad: 'gr', calorias: '183', grasa: '11', carbohidratos: '8.5', proteina: '13' },
      { cantidad_base: '36', unidad: 'gr', calorias: '66', grasa: '4', carbohidratos: '3.1', proteina: '4.6' },
    ]);
  });

  it('lee bloques horizontales que comparten una porción y omite calorías de grasa y valores diarios', () => {
    const text = `Información nutricional | Cantidad por porción %VD | Cantidad por porción %VD
    Tamaño de la porción 1/6 de paquete (80 g) | Grasa total 0 g 0% | Carbohidrato total 59 g 20%
    Porciones por envase aprox. 6 | Grasa saturada 0 g | Fibra 4 g
    Calorías 280 | Grasa trans 0 g | Azúcares 2 g
    Calorías de grasa 0 | Colesterol 0 mg | Proteína 11 g 22%`;
    expect(readNutritionLabel(text)).toEqual({ multipleColumns: false, serving: { cantidad_base: '80', unidad: 'gr' }, values: {
      cantidad_base: '80', unidad: 'gr', calorias: '280', grasa: '0', carbohidratos: '59', proteina: '11',
    } });
  });

  it('deja pendientes los números dudosos en bloques en vez de calcularlos a partir del otro bloque', () => {
    const text = `Información nutricional (100 ml): Calorías 98, Grasa 32 g, Carbohidratos 14 g, Proteína < 1 g.
    Información nutricional (porción): Tamaño de la porción 1 vaso (150 ml), Calorías 146, Grasa 4.8 g, Carbohidratos 21 g.
    No es fuente significativa de proteína.`;
    expect(readNutritionLabel(text).columns?.map(column => column.values)).toEqual([
      { cantidad_base: '100', unidad: 'ml', calorias: '98', carbohidratos: '14' },
      { cantidad_base: '150', unidad: 'ml', calorias: '146', carbohidratos: '21' },
    ]);
  });

  it('requiere los cuatro números y la misma cantidad de referencia antes de compartir', () => {
    const draft = { ...EMPTY_LABEL, nombre: 'Butifarra', unidad: 'gr' as const, cantidad_base: '50', calorias: '80', grasa: '5', proteina: '3,5', carbohidratos: '0' };
    expect(validateSharedLabel('7701101361344', draft)).toMatchObject({ codigo_barras: '07701101361344', cantidad_base: 50, proteina: 3.5, carbohidratos: 0 });
    expect(() => validateSharedLabel('7701101361344', { ...draft, carbohidratos: '' })).toThrow(/Completa las calorías/);
    expect(() => validateSharedLabel('7701101361344', { ...draft, cantidad_base: '5' })).toThrow(/misma columna/);
  });
});
