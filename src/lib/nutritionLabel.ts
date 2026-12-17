import { normalizeFoodBarcode } from './foodBarcode';
import { FOOD_CATEGORIES, type FoodGroup } from '../types/nutrition.types';
import { formatFoodScoopPortion, readFoodScoopCount } from './foodScoopPortion';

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
  unidad: LabelUnit | '';
  cantidad_base: string;
  cantidadPorcion?: string;
  cucharasPorcion?: number;
}

export interface SharedFoodLabel extends Record<LabelNutrient, number> {
  codigo_barras: string;
  nombre: string;
  marca: string;
  grupo: FoodGroup;
  unidad: LabelUnit;
  cantidad_base: number;
  cantidad_porcion?: number | null;
  porcion_cucharas?: number | null;
}

export const EMPTY_LABEL: LabelDraft = {
  nombre: '', marca: '', grupo: 'Mis Alimentos', unidad: '', cantidad_base: '',
  calorias: '', proteina: '', carbohidratos: '', grasa: '',
};

function readDecimal(text: string): number | null {
  const trimmed = text.trim();
  return /^\d{1,6}(?:[.,]\d{1,3})?$/.test(trimmed) ? Number(trimmed.replace(',', '.')) : null;
}

export function readLabelQuantity(value: string): number | undefined {
  const quantity = readDecimal(value);
  return quantity && quantity <= 10_000 ? quantity : undefined;
}

export function missingLabelFields(draft: LabelDraft): string[] {
  return [
    ...(!draft.unidad ? ['unidad de medida'] : []),
    ...(!readLabelQuantity(draft.cantidad_base) ? ['cantidad de referencia'] : []),
    ...(!readLabelQuantity(draft.cantidadPorcion ?? '') ? ['tamaño de porción'] : []),
    ...LABEL_NUTRIENTS.filter(([key]) => readDecimal(draft[key]) === null).map(([, name]) => name.split(' (')[0].toLowerCase()),
  ];
}

export function validateSharedLabel(barcode: string, draft: LabelDraft): SharedFoodLabel {
  const code = normalizeFoodBarcode(barcode);
  if (!code) throw new Error('El código de barras debe ser un GTIN válido.');
  const nombre = draft.nombre.trim();
  const marca = draft.marca.trim();
  if (nombre.length < 2 || nombre.length > 120 || marca.length > 80) throw new Error('Revisa el nombre y la marca del producto.');
  if (draft.grupo !== 'Mis Alimentos' && !FOOD_CATEGORIES.includes(draft.grupo)) throw new Error('Elige una categoría válida.');
  const amount = readLabelQuantity(draft.cantidad_base);
  if (!amount || !draft.unidad) throw new Error('Indica la cantidad en gramos o mililitros de la columna que estás copiando.');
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
  const scoops = draft.cucharasPorcion;
  if (scoops !== undefined && (draft.unidad !== 'gr' || !readFoodScoopCount(scoops))) {
    throw new Error('Indica en gramos el peso de la porción de cuchara medidora.');
  }
  const serving = readLabelQuantity(draft.cantidadPorcion ?? '');
  if (draft.cantidadPorcion && !serving) throw new Error('Revisa el tamaño de porción del envase.');
  if (scoops !== undefined && serving && serving !== amount) throw new Error('El peso de la cuchara debe coincidir con la porción que estás copiando.');
  return { codigo_barras: code, nombre, marca, grupo: draft.grupo, unidad: draft.unidad, cantidad_base: amount,
    calorias, proteina, carbohidratos, grasa, ...(scoops === undefined ? {} : { porcion_cucharas: scoops }),
    ...(serving && scoops === undefined ? { cantidad_porcion: serving } : {}) };
}

const NUTRIENT_ROWS: Record<LabelNutrient, RegExp> = {
  calorias: /^(?:(?:valor|contenido|aporte)\s+)?(?:energetico|energia|calorias|energy)\b/,
  proteina: /^(?:proteinas?|protein)\b/,
  carbohidratos: /^(?:carbohidratos?|hidratos de carbono|total carbohydrate|car[bd]\.\s*total(?:es)?)\b(?!\s+netos?\b)/,
  grasa: /^(?:(?:grasas?|lipidos?)(?:\s+total(?:es)?)?|total fat)\b(?=\s*(?:$|[|(:<>≤≥\d]))/,
};

export function labelNutrient(text: string): LabelNutrient | undefined {
  const line = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^[|│_—“”"'«»\s-]+/, '');
  return LABEL_NUTRIENTS.find(([key]) => NUTRIENT_ROWS[key].test(line))?.[0];
}

type Reference = { cantidad_base: string; unidad: LabelUnit };
type NutritionValues = Partial<Reference & Pick<LabelDraft, LabelNutrient | 'cucharasPorcion'>>;
export type VerifiedNutritionColumns = readonly [NutritionValues & Reference, NutritionValues & Reference];

export interface NutritionLabelColumn {
  label: string;
  values: NutritionValues;
  suggestedAmount?: number;
  servingDetail?: string;
}

// A serving title may gain its printed measure on a second OCR pass.
export function columnBasis(label: string) {
  return label.startsWith('Por 100 ') ? label.split(' ').slice(0, 3).join(' ') : 'porción';
}

export interface NutritionLabelReading {
  values: NutritionValues;
  multipleColumns: boolean;
  columns?: NutritionLabelColumn[];
  serving?: Reference;
  identity?: { name?: string; brand?: string };
  scoops?: number;
  prepared?: boolean;
}

export function isFoodLabelPhoto(file: File) {
  const isImage = file.type ? /^image\/(?:jpeg|png|webp|bmp|avif|hei[cf])$/.test(file.type)
    : /\.(?:jpe?g|png|webp|bmp|avif|hei[cf])$/i.test(file.name);
  return isImage && file.size <= 20 * 1024 * 1024;
}

export function applyLabelSuggestion(values: NutritionValues, catalog: LabelDraft | null): NutritionValues {
  const base = readLabelQuantity(values.cantidad_base ?? '');
  if (!catalog || !values.unidad || values.unidad !== catalog.unidad || !base ||
    base !== readLabelQuantity(catalog.cantidad_base)) return values;
  if (LABEL_NUTRIENTS.some(([key]) => values[key] !== undefined && catalog[key] !== '' &&
    readDecimal(values[key]) !== readDecimal(catalog[key]))) return values;
  const completed = { ...values };
  for (const [key] of LABEL_NUTRIENTS) if (completed[key] === undefined && catalog[key] !== '') completed[key] = catalog[key];
  return completed;
}

export function completeMatchingLabelColumns(columns: readonly NutritionLabelColumn[], verified: VerifiedNutritionColumns | undefined) {
  if (!verified || columns.length !== 2) return undefined;
  const unit = verified[0].unidad === 'gr' ? 'g' : 'ml';
  const base = columns.findIndex(column => column.label === `Por 100 ${unit}`);
  const serving = columns.findIndex(column => /^Por porción(?:\s*\([^)]*\))?$/.test(column.label));
  if (base < 0 || serving < 0) return undefined;
  const packageOrder = [base, serving];
  const matches = packageOrder.every((index, i) => {
    const { values } = columns[index];
    const reference = verified[i];
    if (values.unidad && values.unidad !== reference.unidad) return false;
    if (values.cantidad_base && readDecimal(values.cantidad_base) !== readDecimal(reference.cantidad_base)) return false;
    const observed = LABEL_NUTRIENTS.filter(([key]) => values[key] !== undefined);
    return observed.length >= 2 && observed.every(([key]) => reference[key] !== undefined &&
      readDecimal(values[key]!) === readDecimal(reference[key]!));
  });
  if (!matches) return undefined;
  return columns.map((column, index) => {
    const reference = verified[packageOrder.indexOf(index)];
    const values: NutritionValues = { ...column.values, cantidad_base: column.values.cantidad_base ?? reference.cantidad_base,
      unidad: column.values.unidad ?? reference.unidad };
    for (const [key] of LABEL_NUTRIENTS) if (values[key] === undefined) values[key] = reference[key];
    return { label: index === serving ? `Por porción (${reference.cantidad_base} ${unit})` : column.label, values };
  });
}

function reference(amount: string, unit: string): Reference {
  return { cantidad_base: amount.replace(',', '.'), unidad: /^(?:ml|mililitro)/.test(unit) ? 'ml' : 'gr' };
}

const COLUMN_HEADER = /\b(?:por\s+(?:cada\s+)?(\d+(?:[.,]\d+)?)|(100))\s*(ml|gr|g)\b(\s+preparad[oa]s?)?|\bpor\s+(?:porcion|racion)\b(\s+preparad[oa]s?)?(?:\s*\((\d+(?:[.,]\d+)?)\s*(ml|gr|g)\))?/g;
const GRAM_OR_ML = /(\d+(?:[.,]\d+)?)\s*(ml|mililitros?|gramos?|gr|g)\b/g;

function readPrintedServing(lines: string[]) {
  const line = lines.find(line => /^(?:[^a-z\d]*[a-z]{0,3}mano(?:\s+de)?\s+)?(?:la\s+)?(?:porcion|racion)\b/.test(line));
  // The amount following the mixing instructions is an ingredient, never the powder's reference weight.
  const mix = line?.match(/\b(?:en|con)\s+\d+(?:[.,]\d+)?\s*(?:ml|mililitros?)\b/);
  const referenceText = line?.slice(0, mix?.index);
  const amounts = [...(referenceText?.matchAll(GRAM_OR_ML) ?? [])];
  const scoop = referenceText?.match(/\b(\d+(?:[.,]\d+)?)\s+cucharas?\s+medidoras?\s*\(\s*(\d+(?:[.,]\d+)?)\s*(?:gramos?|gr|g)\s*\)/);
  const cucharasPorcion = scoop ? readFoodScoopCount(readDecimal(scoop[1])) : undefined;
  const scoopGrams = scoop ? readDecimal(scoop[2]) : null;
  const values: (Reference & Pick<LabelDraft, 'cucharasPorcion'>) | undefined = cucharasPorcion && scoopGrams && scoopGrams <= 10_000
    ? { ...reference(String(scoopGrams), 'g'), cucharasPorcion }
    : amounts.length === 1 ? reference(amounts[0][1], amounts[0][2]) : undefined;
  return { line, referenceText, values, mixedWithWater: Boolean(mix && /\bde\s+agua\b/.test(line ?? '')) };
}

function readColumnDefinitions(lines: string[], serving: ReturnType<typeof readPrintedServing>): NutritionLabelColumn[] {
  for (let i = 0; i < lines.length; i++) {
    const headers = [...lines[i].matchAll(COLUMN_HEADER)];
    if (headers.length === 1) {
      const next = i + (/^preparad[oa]s?\b/.test(lines[i + 1] ?? '') ? 2 : 1);
      if (/^por\s/.test(lines[next] ?? '')) headers.push(...lines[next].matchAll(COLUMN_HEADER));
    }
    if (headers.length !== 2) continue;
    const preparedLabel = headers.some(header => header[4] || header[5]) || serving.mixedWithWater;
    const columns = headers.map(([, amount, bareHundred, unit, , , servingAmount, servingUnit]) => {
      if (amount || bareHundred) {
        const values = reference(amount || bareHundred, unit);
        const suffix = preparedLabel ? ' preparados' : '';
        return { label: `Por ${values.cantidad_base} ${unit === 'ml' ? 'ml' : 'g'}${suffix}`, values };
      }
      const prefix = preparedLabel ? 'Por porción preparada' : 'Por porción';
      const explicit = servingAmount ? reference(servingAmount, servingUnit) : undefined;
      const printed = serving.values;
      if (printed?.cucharasPorcion && (!explicit || (explicit.unidad === printed.unidad && Number(explicit.cantidad_base) === Number(printed.cantidad_base)))) {
        return { label: formatFoodScoopPortion(Number(printed.cantidad_base), printed.cucharasPorcion), values: printed };
      }
      const values = explicit ?? printed;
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

function normalizeLabelText(text: string) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

const LABEL_PANEL = /\b(?:informacion\s+nutricional|datos\s+nutricionales|valores?\s+nutricionales?)\s*\(?\s*(?:por\s+(?:cada\s+)?)?(?:(100)\s*(ml|gr|g)\b|(porcion|racion)\b)\s*\)?/g;
const INLINE_SERVING = /\b(?:tamano\s+de\s+(?:la\s+)?(?:porcion|racion)|(?:porcion|racion)(?=\s*:))\s*:?[\s|]*([^%]*?)(?=\b(?:(?:numero\s+de\s+)?porciones\b|cantidad\s+por\s+(?:porcion|racion)\b|calorias\b|energia\b|grasa\b|carbohidratos?\b|proteinas?\b|informacion\s+nutricional\b)|$)/g;
const DECIMAL = String.raw`(\d+(?:[.,]\d+)?)`;
const GRAM_UNIT = String.raw`(?:gr?\b|\s[qy9](?=\s*[,;]))`;
const INLINE_NUTRIENTS: Record<LabelNutrient, RegExp> = {
  calorias: new RegExp(String.raw`\b(?:calorias(?!\s+(?:de|provenientes)\b)(?:\s*\(\s*kcal\s*\))?|(?:valor\s+)?energetico|energia)\s*[:|]?\s*${DECIMAL}\s*(kcal\b|kj\b)?(?!\d|[.,]\d|\s*%|\s*(?:g|gr|mg)\b)`, 'g'),
  proteina: new RegExp(String.raw`\bproteinas?\s*[:|]?\s*${DECIMAL}\s*${GRAM_UNIT}`, 'g'),
  carbohidratos: new RegExp(String.raw`\b(?:carbohidratos?(?:\s+total(?:es)?)?|hidratos\s+de\s+carbono|car[bd]\.\s*total(?:es)?)\s*[:|]?\s*${DECIMAL}\s*${GRAM_UNIT}`, 'g'),
  grasa: new RegExp(String.raw`\b(?:grasas?(?:\s+total(?:es)?)?|lipidos?(?:\s+total(?:es)?)?)\s*[:|]?\s*${DECIMAL}\s*${GRAM_UNIT}`, 'g'),
};

function readInlineNutrients(text: string): NutritionValues {
  const panel = text.split(/\b(?:ingredientes|no\s+es\s+(?:una\s+)?fuente\s+significativa)\b/)[0];
  const values: NutritionValues = {};
  for (const [key] of LABEL_NUTRIENTS) {
    const readings = new Set([...panel.matchAll(INLINE_NUTRIENTS[key])].flatMap(([, value, unit]) => {
      const amount = readDecimal(value);
      return amount === null ? [] : [String(unit === 'kj' ? Math.round(amount / 4.184 * 100) / 100 : amount)];
    }));
    if (readings.size === 1) values[key] = readings.values().next().value;
  }
  return values;
}

function readInlineServing(text: string): Reference | undefined {
  const measures = [...text.matchAll(INLINE_SERVING)].flatMap(([, detail]) => {
    const measure = detail.trim().replace(/\((\d+(?:[.,]\d+)?)\s+[qy9]\s*\)/g, '($1 g)');
    const serving = readPrintedServing([`porcion ${measure}`]).values;
    return serving && readLabelQuantity(serving.cantidad_base) ? [serving] : [];
  });
  const first = measures[0];
  if (first && measures.every(measure => first.unidad === measure.unidad && Number(first.cantidad_base) === Number(measure.cantidad_base))) return first;
  return undefined;
}

function discardImpossibleAmounts(values: NutritionValues) {
  const quantity = Number(values.cantidad_base);
  if (!quantity) return;
  for (const [key] of LABEL_NUTRIENTS) {
    const maximum = quantity * (key === 'calorias' ? 10 : values.unidad === 'gr' ? 1.05 : 1.6);
    if (Number(values[key]) > maximum) delete values[key];
  }
}

/** Reads independently headed panels or a label with one serving shared by all panels. */
export function readTextNutritionLabel(text: string): NutritionLabelReading | undefined {
  const flat = normalizeLabelText(text).replace(/\s+/g, ' ').replace(/\bcalor\s+ias\b/g, 'calorias')
    // The OCR model regularly reads a printed g as 9 in the standard reference heading.
    .replace(/(\bnutricional\s*\(\s*100)\s*[9qy](\s*\)\s*:)/g, '$1 g$2');
  const serving = readInlineServing(flat);
  const panels = [...flat.matchAll(LABEL_PANEL)];
  const standard = panels.filter(panel => panel[1]);
  const portions = panels.filter(panel => panel[3]);
  if (standard.length === 1 && portions.length === 1) {
    const base = reference(standard[0][1], standard[0][2]);
    const columns = panels.map((panel, index) => {
      const basis = panel[1] ? base : serving;
      const unit = basis?.unidad === 'ml' ? 'ml' : 'g';
      const label = panel[1] ? `Por 100 ${unit}` : basis ? `Por porción (${basis.cantidad_base} ${unit})` : 'Por porción';
      const nutrients = readInlineNutrients(flat.slice(panel.index + panel[0].length, panels[index + 1]?.index));
      const values = { ...basis, ...nutrients };
      discardImpossibleAmounts(values);
      return { label, values };
    });
    if (base.unidad === serving?.unidad) {
      const ratio = Number(serving.cantidad_base) / Number(base.cantidad_base);
      const [standardValues, servingValues] = columns[0].label.startsWith('Por 100 ')
        ? columns.map(column => column.values) : [...columns].reverse().map(column => column.values);
      for (const [key] of LABEL_NUTRIENTS) {
        const first = Number(standardValues[key]), second = Number(servingValues[key]);
        // Compare two printed values only to reject conflicts. Never calculate a suggestion from the other panel.
        if (Math.abs(first * ratio - second) > Math.max(1 + ratio, .1 * Math.max(first * ratio, second))) {
          delete standardValues[key];
          delete servingValues[key];
        }
      }
    }
    return { values: {}, multipleColumns: true, columns };
  }

  // Side-by-side panels may all use the same serving. A second printed basis makes that unsafe.
  if (!serving || panels.length || /\b(?:por\s+)?100\s*(?:g|gr|ml)\b/.test(flat)) return undefined;
  const heading = /\b(?:informacion\s+nutricional|cantidad\s+por\s+(?:porcion|racion))\b/.exec(flat);
  if (!heading) return undefined;
  const values = { ...serving, ...readInlineNutrients(flat.slice(heading.index)) };
  discardImpossibleAmounts(values);
  if (LABEL_NUTRIENTS.some(([key]) => values[key] !== undefined)) return { values, serving, multipleColumns: false };
  return undefined;
}

export function readNutritionLabel(text: string): NutritionLabelReading {
  const lines = normalizeLabelText(text).split(/\r?\n/)
    .map(line => line.replace(/^[|│_—\s-]+/, '').trim()).filter(Boolean);
  const serving = readPrintedServing(lines);
  const columns = readColumnDefinitions(lines, serving);
  if (columns.length) {
    const values = readNutrientRows(lines, columns.length);
    return { values: {}, multipleColumns: true, columns: columns.map((column, index) => ({ ...column, values: { ...column.values, ...values[index] } })) };
  }
  const textReading = readTextNutritionLabel(text);
  if (textReading) return textReading;
  const bases = new Map<string, { cantidad_base: string; unidad: LabelUnit }>();
  for (const line of lines) {
    if (!/\b(?:porcion|por cada|por\s+\d+|serving)\b|^100\s*(?:g|ml)\b/.test(line) || /\b(?:porciones|raciones)\s+por\s+envase\b/.test(line)) continue;
    const text = line === serving.line ? serving.referenceText ?? line : line;
    for (const [, amount, unit] of text.matchAll(GRAM_OR_ML)) {
      const base = reference(amount, unit);
      bases.set(`${base.cantidad_base}:${base.unidad}`, base);
    }
  }
  const header = lines.join(' ');
  const multipleColumns = /\b(?:por\s+)?100\s*(?:g|ml)\b/.test(header) && /\bpor\s+(?:porcion|racion)\b/.test(header);
  if (bases.size > 1 || multipleColumns) return { values: {}, multipleColumns: true };
  if (bases.size !== 1) return { values: {}, multipleColumns: false };

  const [values] = readNutrientRows(lines, 1);
  const base = bases.values().next().value;
  const scoops = serving.values?.cucharasPorcion;
  const printedPortion = serving.values;
  return { values: { ...base, ...values, ...(scoops ? { cucharasPorcion: scoops } : {}) }, multipleColumns: false,
    ...(printedPortion && { serving: { cantidad_base: printedPortion.cantidad_base, unidad: printedPortion.unidad } }) };
}
