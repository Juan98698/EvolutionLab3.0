import { describe, expect, it } from 'vitest';
import { normalizeFoodBarcode } from '../foodBarcode';
import { EMPTY_LABEL, readNutritionLabel, validateSharedLabel } from '../nutritionLabel';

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
    expect(readNutritionLabel(text)).toEqual({ multipleColumns: false, values: {
      cantidad_base: '50', unidad: 'gr', calorias: '100', grasa: '4.5', carbohidratos: '10', proteina: '0',
    } });
  });

  it('deja los valores sin sugerir cuando la foto mezcla dos cantidades de referencia', () => {
    expect(readNutritionLabel('Tamaño de porción 50 g\nPor 100 g | Por porción\nGrasa total 8 g 4 g')).toEqual({ values: {}, multipleColumns: true });
    expect(readNutritionLabel('Grasa total 8 g').values).toEqual({});
    expect(readNutritionLabel('Por 100 g\nGrasa total 8 g 4 g').values).not.toHaveProperty('grasa');
  });

  it('requiere los cuatro números y la misma cantidad de referencia antes de compartir', () => {
    const draft = { ...EMPTY_LABEL, nombre: 'Butifarra', cantidad_base: '50', calorias: '80', grasa: '5', proteina: '3,5', carbohidratos: '0' };
    expect(validateSharedLabel('7701101361344', draft)).toMatchObject({ codigo_barras: '07701101361344', cantidad_base: 50, proteina: 3.5, carbohidratos: 0 });
    expect(() => validateSharedLabel('7701101361344', { ...draft, carbohidratos: '' })).toThrow(/Completa las calorías/);
    expect(() => validateSharedLabel('7701101361344', { ...draft, cantidad_base: '5' })).toThrow(/misma columna/);
  });
});
