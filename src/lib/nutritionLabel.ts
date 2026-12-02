import { normalizeFoodBarcode } from './foodBarcode';
import { FOOD_CATEGORIES, type FoodGroup } from '../types/nutrition.types';

export const LABEL_NUTRIENTS = [
  ['calorias', 'Calorías (kcal)'],
  ['proteina', 'Proteína (g)'],
  ['carbohidratos', 'Carbohidratos (g)'],
  ['grasa', 'Grasa total (g)'],
] as const;

type LabelNutrient = (typeof LABEL_NUTRIENTS)[number][0];
type LabelUnit = 'gr' | 'ml';

export interface LabelDraft extends Record<LabelNutrient, string> {
  nombre: string;
  marca: string;
  grupo: FoodGroup;
  unidad: LabelUnit;
  cantidad_base: string;
}

export interface SharedFoodLabel extends Record<LabelNutrient, number> {
  codigo_barras: string;
  nombre: string;
  marca: string;
  grupo: FoodGroup;
  unidad: LabelUnit;
  cantidad_base: number;
}

export const EMPTY_LABEL: LabelDraft = {
  nombre: '', marca: '', grupo: 'Mis Alimentos', unidad: 'gr', cantidad_base: '',
  calorias: '', proteina: '', carbohidratos: '', grasa: '',
};

function readDecimal(text: string): number | null {
  const trimmed = text.trim();
  return /^\d{1,6}(?:[.,]\d{1,3})?$/.test(trimmed) ? Number(trimmed.replace(',', '.')) : null;
}

export function validateSharedLabel(barcode: string, draft: LabelDraft): SharedFoodLabel {
  const code = normalizeFoodBarcode(barcode);
  if (!code) throw new Error('El código de barras debe ser un GTIN válido.');
  const nombre = draft.nombre.trim();
  const marca = draft.marca.trim();
  if (nombre.length < 2 || nombre.length > 120 || marca.length > 80) throw new Error('Revisa el nombre y la marca del producto.');
  if (draft.grupo !== 'Mis Alimentos' && !FOOD_CATEGORIES.includes(draft.grupo)) throw new Error('Elige una categoría válida.');
  const amount = readDecimal(draft.cantidad_base);
  if (!amount || amount > 10_000 || !['gr', 'ml'].includes(draft.unidad)) throw new Error('Indica la cantidad en gramos o mililitros de la columna que estás copiando.');
  const calorias = readDecimal(draft.calorias);
  const proteina = readDecimal(draft.proteina);
  const carbohidratos = readDecimal(draft.carbohidratos);
  const grasa = readDecimal(draft.grasa);
  if (calorias === null || proteina === null || carbohidratos === null || grasa === null) {
    throw new Error('Completa las calorías y los tres macros. Escribe 0 solo cuando así lo indique la tabla.');
  }
  if (calorias > amount * 10 || proteina + carbohidratos + grasa > amount * (draft.unidad === 'gr' ? 1.05 : 1.6)) {
    throw new Error('Los valores no corresponden a la cantidad indicada. Revisa que vengan de la misma columna.');
  }
  return { codigo_barras: code, nombre, marca, grupo: draft.grupo, unidad: draft.unidad, cantidad_base: amount,
    calorias, proteina, carbohidratos, grasa };
}

const NUTRIENT_ROWS: Record<LabelNutrient, RegExp> = {
  calorias: /^(?:(?:valor|contenido|aporte)\s+)?(?:energetico|energia|calorias|energy)\b/,
  proteina: /^(?:proteinas?|protein)\b/,
  carbohidratos: /^(?:carbohidratos?|hidratos de carbono|total carbohydrate)\b(?!\s+netos?\b)/,
  grasa: /^(?:(?:grasas?|lipidos?)(?:\s+total(?:es)?)?|total fat)\b(?=\s*(?:$|[|(:<>≤≥\d]))/,
};

export function labelNutrient(text: string): LabelNutrient | undefined {
  const line = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^[|│_—\s]+/, '');
  return LABEL_NUTRIENTS.find(([key]) => NUTRIENT_ROWS[key].test(line))?.[0];
}

type Reference = Pick<LabelDraft, 'cantidad_base' | 'unidad'>;
type NutritionValues = Partial<Pick<LabelDraft, LabelNutrient | keyof Reference>>;

export interface NutritionLabelColumn {
  label: string;
  values: NutritionValues;
}

export interface NutritionLabelReading {
  values: NutritionValues;
  multipleColumns: boolean;
  columns?: NutritionLabelColumn[];
}

function reference(amount: string, unit: string): Reference {
  return { cantidad_base: amount.replace(',', '.'), unidad: /^(?:ml|mililitro)/.test(unit) ? 'ml' : 'gr' };
}

const COLUMN_HEADER = /\b(?:por\s+(?:cada\s+)?(\d+(?:[.,]\d+)?)|(100))\s*(ml|gr|g)\b(\s+preparad[oa]s?)?|\bpor\s+(?:porcion|racion)\b(\s+preparad[oa]s?)?(?:\s*\((\d+(?:[.,]\d+)?)\s*(ml|gr|g)\))?/g;
const GRAM_OR_ML = /(\d+(?:[.,]\d+)?)\s*(ml|mililitros?|gramos?|gr|g)\b/g;

function readColumnDefinitions(lines: string[]): NutritionLabelColumn[] {
  const servingLine = lines.find(line => /^(?:t?amano(?:\s+de)?\s+)?(?:la\s+)?(?:porcion|racion)\b/.test(line));
  const servingAmounts = [...(servingLine?.matchAll(GRAM_OR_ML) ?? [])];
  const serving = servingAmounts.length === 1 ? reference(servingAmounts[0][1], servingAmounts[0][2]) : undefined;
  const waterMix = servingLine?.match(/\b(\d+(?:[.,]\d+)?)\s*(?:gramos?|gr|g)\b[) ]*\s+en\s+(\d+(?:[.,]\d+)?)\s*(?:ml|mililitros?)\s+de\s+agua\b/);
  const scoop = servingLine?.match(/\b\d+(?:[.,]\d+)?\s+cucharas?\s+medidoras?(?=\s*\()/)?.[0];
  for (let i = 0; i < lines.length; i++) {
    const headers = [...lines[i].matchAll(COLUMN_HEADER)];
    if (headers.length === 1) {
      const next = i + (/^preparad[oa]s?\b/.test(lines[i + 1] ?? '') ? 2 : 1);
      if (/^por\s/.test(lines[next] ?? '')) headers.push(...lines[next].matchAll(COLUMN_HEADER));
    }
    if (headers.length !== 2) continue;
    const preparedLabel = headers.some(header => header[4] || header[5]) || Boolean(waterMix);
    const columns = headers.map(([, amount, bareHundred, unit, , , servingAmount, servingUnit]) => {
      if (amount || bareHundred) {
        const values = reference(amount || bareHundred, unit);
        const suffix = preparedLabel ? ' preparados' : '';
        return { label: `Por ${values.cantidad_base} ${unit === 'ml' ? 'ml' : 'g'}${suffix}`, values };
      }
      if (preparedLabel && waterMix) {
        const values = reference(waterMix[1], 'g');
        const measure = scoop ? `${scoop} (${waterMix[1]} g)` : `${waterMix[1]} g de polvo`;
        return { label: `Por porción preparada · ${measure} en ${waterMix[2]} ml de agua`, values };
      }
      const prefix = preparedLabel ? 'Por porción preparada' : 'Por porción';
      // The amount of water is an ingredient. It does not state the finished volume.
      if (preparedLabel && !servingAmount && /\b(?:de\s+agua|(?:en|con)\s+\d)/.test(servingLine ?? '')) return { label: prefix, values: {} };
      const values = servingAmount ? reference(servingAmount, servingUnit) : serving;
      return { label: values ? `${prefix} (${values.cantidad_base} ${values.unidad === 'ml' ? 'ml' : 'g'})` : prefix, values: values ?? {} };
    });
    if (columns[0].label !== columns[1].label) return columns;
  }
  return [];
}

function readNutrientRows(lines: string[], count: number): NutritionValues[] {
  const columns: NutritionValues[] = Array.from({ length: count }, () => ({}));
  for (const [key] of LABEL_NUTRIENTS) {
    const pattern = NUTRIENT_ROWS[key];
    const rows = lines.map((line, index) => pattern.test(line) ? index : -1).filter(index => index >= 0);
    if (rows.length !== 1) continue;
    const index = rows[0];
    const suffix = lines[index].replace(pattern, '')
      .replace(/^[^\d(]*\([^()]*\)/, '') // La unidad entre paréntesis pertenece al título de la fila.
      .split(/\bpor\s+(?:cada\s+)?(?:\d|porcion\b|racion\b)/)[0];
    const next = lines[index + 1];
    // Algunas tablas imprimen la fila de calorías debajo del encabezado.
    const text = !/\d/.test(suffix) && /^[|\s]*[<>≤≥]?\s*\d/.test(next ?? '') ? next : suffix;
    const numbers = [...text.matchAll(/([<>≤≥]?\s*)(\d+(?:[.,]\d+)?)\s*(kcal|kj|mg|gr|g|%)?/g)]
      .filter(([, , , unit]) => unit !== '%');
    const units = key === 'calorias' ? ['kcal', 'kj'] : ['g', 'gr'];
    const kcal = numbers.filter(([, , , unit]) => unit === 'kcal');
    const cells = key === 'calorias' && kcal.length === count && numbers.every(([, , , unit]) => units.includes(unit)) ? kcal : numbers;
    // Una celda desaparecida no permite atribuir la restante a una columna.
    if (cells.length !== count) continue;
    cells.forEach(([, qualifier, value, unit], column) => {
      if (qualifier.trim() || (unit && !units.includes(unit))) return;
      const parsed = readDecimal(value);
      if (parsed !== null) columns[column][key] = String(unit === 'kj' ? Math.round(parsed / 4.184 * 100) / 100 : parsed);
    });
  }
  return columns;
}

export function readNutritionLabel(text: string): NutritionLabelReading {
  const lines = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/\r?\n/)
    .map(line => line.replace(/^[|│_—\s-]+/, '').trim()).filter(Boolean);
  const columns = readColumnDefinitions(lines);
  if (columns.length) {
    const values = readNutrientRows(lines, columns.length);
    return { values: {}, multipleColumns: true, columns: columns.map((column, index) => ({ ...column, values: { ...column.values, ...values[index] } })) };
  }
  const bases = new Map<string, { cantidad_base: string; unidad: LabelUnit }>();
  for (const line of lines) {
    if (!/\b(?:porcion|por cada|por\s+\d+|serving)\b|^100\s*(?:g|ml)\b/.test(line) || /\b(?:porciones|raciones)\s+por\s+envase\b/.test(line)) continue;
    for (const [, amount, unit] of line.matchAll(GRAM_OR_ML)) {
      const base = reference(amount, unit);
      bases.set(`${base.cantidad_base}:${base.unidad}`, base);
    }
  }
  const header = lines.join(' ');
  const multipleColumns = /\b(?:por\s+)?100\s*(?:g|ml)\b/.test(header) && /\bpor\s+(?:porcion|racion)\b/.test(header);
  if (bases.size > 1 || multipleColumns) return { values: {}, multipleColumns: true };
  if (bases.size !== 1) return { values: {}, multipleColumns: false };

  const [values] = readNutrientRows(lines, 1);
  return { values: { ...bases.values().next().value, ...values }, multipleColumns: false };
}
