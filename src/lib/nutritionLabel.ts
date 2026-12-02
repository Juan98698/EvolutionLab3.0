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
  carbohidratos: /^(?:carbohidratos?|hidratos de carbono|total carbohydrate)\b/,
  grasa: /^(?:grasas?|lipidos?|total fat)\b(?!\s+(?:saturada|trans|monoinsaturada|poliinsaturada|insaturada))/,
};

export function readNutritionLabel(text: string): { values: Partial<LabelDraft>; multipleColumns: boolean } {
  const lines = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/\r?\n/).map(line => line.trim());
  const bases = new Map<string, { cantidad_base: string; unidad: LabelUnit }>();
  for (const line of lines) {
    if (!/\b(?:porcion|por cada|por\s+\d+|serving)\b|^100\s*(?:g|ml)\b/.test(line)) continue;
    for (const [, amount, unit] of line.matchAll(/(\d+(?:[.,]\d+)?)\s*(ml|gr|g)\b/g)) {
      const quantity = amount.replace(',', '.');
      const unidad = unit === 'ml' ? 'ml' : 'gr';
      bases.set(`${quantity}:${unidad}`, { cantidad_base: quantity, unidad });
    }
  }
  const header = lines.join(' ');
  const multipleColumns = /\b(?:por\s+)?100\s*(?:g|ml)\b/.test(header) && /\bpor\s+(?:porcion|racion)\b/.test(header);
  if (bases.size > 1 || multipleColumns) return { values: {}, multipleColumns: true };
  if (bases.size !== 1) return { values: {}, multipleColumns: false };

  const values: Partial<LabelDraft> = { ...bases.values().next().value };
  for (const [key] of LABEL_NUTRIENTS) {
    const rows = lines.filter(line => NUTRIENT_ROWS[key].test(line));
    if (rows.length !== 1) continue;
    const numbers = [...rows[0].matchAll(/(\d+(?:[.,]\d+)?)\s*(kcal|kj|g|%)?/g)].filter(([, , unit]) => unit !== '%');
    const kcal = numbers.filter(([, , unit]) => unit === 'kcal');
    if (key === 'calorias' && kcal.length === 1 && numbers.every(([, , unit]) => unit === 'kcal' || unit === 'kj')) {
      values.calorias = kcal[0][1].replace(',', '.');
    } else if (numbers.length === 1) {
      const [, value, unit] = numbers[0];
      const parsed = readDecimal(value);
      if (parsed !== null) values[key] = String(key === 'calorias' && unit === 'kj' ? Math.round(parsed / 4.184 * 100) / 100 : parsed);
    }
  }
  return { values, multipleColumns: false };
}
