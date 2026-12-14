import { PSM, type Block, type Worker } from 'tesseract.js';
import type { findFoodLabelGrid, LabelCell } from './foodLabelGridGeometry';
import { cellImage, inkBands, widen } from './foodLabelCellImage';
import { readFoodLabelNumbers } from './foodLabelNumberOcr';
import { columnBasis, LABEL_NUTRIENTS, labelNutrient, readNutritionLabel, type NutritionLabelReading } from './nutritionLabel';

function hasPrintedGram(token: string, amount: string, blocks: Block[] | null, canvas: HTMLCanvasElement): boolean {
  const lines = blocks?.flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines)) ?? [];
  const parts = token.trim().split(/\s+/);
  const words = lines.flatMap(line => line.words.flatMap((_, i) => {
    const span = line.words.slice(i, i + parts.length);
    return span.map(word => word.text).join(' ') === parts.join(' ') ? [span] : [];
  }))[0];
  if (!words) return false;
  const x0 = Math.min(...words.map(word => word.bbox.x0));
  const x1 = Math.max(...words.map(word => word.bbox.x1));
  const y0 = Math.min(...words.map(word => word.bbox.y0));
  const y1 = Math.max(...words.map(word => word.bbox.y1));
  const { width, height } = canvas;
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, width, height);
  const box = { left: x0, right: x1, top: Math.max(0, y0 - 3), bottom: Math.min(height, y1 + 3) };
  // A lowercase printed g has a lower top and a descender. A digit 9 shares
  // the number's height and baseline. Check the printed shape at both contrasts.
  const parentheses = token.startsWith('(');
  return [120, 135].every(threshold => {
    const bands = inkBands(data, width, box, threshold);
    if (bands.length !== amount.length + (parentheses ? 3 : 1)) return false;
    const start = parentheses ? 1 : 0;
    const digits = bands.slice(start, start + amount.length);
    const unit = bands[start + amount.length];
    const top = Math.min(...digits.map(digit => digit.top));
    const bottom = Math.max(...digits.map(digit => digit.bottom));
    const digitHeight = bottom - top;
    return digitHeight > 0 && unit.top - top > digitHeight * .18 && unit.bottom - bottom > digitHeight * .16;
  });
}

function recoverServingGrams(text: string, blocks: Block[] | null, canvas: HTMLCanvasElement): string {
  const measure = /\b\d+[ \t]+(?:cucharas?[ \t]+medidoras?|cucharadas?|unidad(?:es)?|tajadas?|rebanadas?|piezas?)[ \t]*(\((\d{1,4})[ \t]*9\))(?=\s|[.,;]|$)/i;
  const match = text.match(measure);
  if (!match) return text;
  const [, token, amount] = match;
  return hasPrintedGram(token, amount, blocks, canvas) ? text.replace(measure, phrase => phrase.replace(token, `(${amount} g)`)) : text;
}

function columnHeading(text: string) {
  const normalized = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const prepared = /preparad[oa]/.test(normalized);
  const quantity = normalized.match(/\b100\s*(m[il1]|gr?)(?=\s|[|.]|$)/);
  if (quantity) return `Por 100 ${quantity[1].startsWith('m') ? 'ml' : 'g'}${prepared ? ' preparados' : ''}`;
  if (/\bp[oe]r\s*p[oe]rci?o[nr]?\b/.test(normalized)) return prepared ? 'Por porción preparada' : 'Por porción';
  return '';
}

export async function readRuledFoodLabel(source: HTMLCanvasElement, grid: NonNullable<ReturnType<typeof findFoodLabelGrid>>,
  worker: Worker, signal: AbortSignal, baseline?: NutritionLabelReading | null): Promise<NutritionLabelReading | null> {
  const { scale } = grid;
  async function read(image: HTMLCanvasElement) {
    signal.throwIfAborted();
    return (await worker.recognize(image)).data;
  }
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, tessedit_char_whitelist: '' });
  const bases: string[] = [];
  for (const cell of grid.header) {
    const image = cellImage(source, cell, scale, 95, 276);
    signal.throwIfAborted();
    const { data } = await worker.recognize(image, {}, { text: true, blocks: true });
    let base = columnHeading(data.text);
    if (!base && /\b1009\b/.test(data.text) && hasPrintedGram('1009', '100', data.blocks, image)) {
      base = columnHeading(data.text.replace(/\b1009\b/, '100 g'));
    }
    if (!base) base = columnHeading((await read(widen(image, 1.5))).text);
    if (!base) base = columnHeading((await read(cellImage(source, cell, scale, 95, 660))).text);
    if (!base) base = columnHeading((await read(widen(image, 1.75))).text);
    bases.push(base);
  }
  if (!bases.every(Boolean) || bases[0] === bases[1]) return null;

  const { caption } = grid;
  const sizeLine = { left: caption.left + 4, right: grid.header[1].right, top: caption.top - .58 * caption.height,
    bottom: caption.top - .22 * caption.height };
  const includesServing = (text: string) => readNutritionLabel(`${text}\n${bases.join(' | ')}`).columns?.find((_, i) => bases[i].startsWith('Por porción'))?.values.cantidad_base;
  async function readServing(image: HTMLCanvasElement) {
    signal.throwIfAborted();
    const { data } = await worker.recognize(image, {}, { text: true, blocks: true });
    return recoverServingGrams(data.text, data.blocks, image);
  }
  let portion = '';
  let hasLiquidServingMeasure = false;
  function considerServing(text: string) {
    // An unreadable portion on a powder label cannot be deduced from the volume of the prepared drink.
    hasLiquidServingMeasure ||= /porci[oó]n[^\n]*\bvas[ou]s?\b/i.test(text);
    if (includesServing(text)) portion = text;
  }
  if (grid.servingBox) {
    const servingImage = cellImage(source, grid.servingBox, scale, 190, 1250);
    considerServing(await readServing(servingImage));
    if (!portion) considerServing(await readServing(widen(servingImage, 2)));
  }
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });
  if (sizeLine.top > 0 && !portion) considerServing(await readServing(cellImage(source, sizeLine, scale, 95, 1000)));
  if (sizeLine.top > 0 && !portion) {
    const tighter = { ...sizeLine, left: caption.left + .08 * caption.width, top: caption.top - .51 * caption.height,
      right: sizeLine.right - .09 * (sizeLine.right - sizeLine.left) };
    considerServing(await readServing(cellImage(source, tighter, scale, 105, 1080)));
  }
  const captionBox = { left: caption.left, top: caption.top, right: caption.right, bottom: grid.header[0].bottom };
  let captionText = (await read(cellImage(source, captionBox, scale, 95, 660))).text.trim();
  if (labelNutrient(captionText) !== 'calorias') captionText = (await read(cellImage(source, caption, scale, 95, 660))).text.trim();
  if (labelNutrient(captionText) !== 'calorias') return null;
  const reading = readNutritionLabel([portion, bases.join(' | ')].join('\n'));
  const columns = reading.columns;
  if (!columns || columns.length !== 2) return null;
  const prior = baseline?.columns;
  const aligned = prior?.length === 2 && prior.every((col, i) => columnBasis(col.label) === columnBasis(columns[i].label));
  const needed = new Set(LABEL_NUTRIENTS.map(([key]) => key).filter(key => !aligned || prior.some(col => col.values[key] === undefined)));
  const recognized: { key: (typeof LABEL_NUTRIENTS)[number][0]; values: [LabelCell, LabelCell] }[] = [];
  if (needed.delete('calorias')) recognized.push({ key: 'calorias', values: grid.energy });
  for (const { label, values } of grid.rows) {
    if (!needed.size) break;
    const name = (await read(cellImage(source, label, scale, 95, 660))).text.trim();
    const nutrient = labelNutrient(name);
    if (nutrient && needed.delete(nutrient)) recognized.push({ key: nutrient, values });
  }
  const prepared = bases.some(base => /preparad/.test(base));
  const volume = !prepared && bases[0] === 'Por 100 ml' && bases[1] === 'Por porción';
  const missingVolume = volume && hasLiquidServingMeasure && !columns[1].values.cantidad_base;
  const standardMass = bases[0] === 'Por 100 g' && bases[1] === 'Por porción' && columns[1].values.unidad !== 'ml';
  const validRatio = (first?: number, second?: number) => {
    const ratio = first && second ? second / first : 0;
    if (ratio < .25 || ratio > 8) return undefined;
    const serving = Number(columns[1].values.cantidad_base);
    if (standardMass && (!serving || Math.abs(ratio * 100 - serving) <= 2)) return ratio;
    return prepared || missingVolume ? ratio : undefined;
  };
  let ratio = aligned ? validRatio(Number(prior[0].values.calorias), Number(prior[1].values.calorias)) : undefined;
  for (const row of recognized) {
    const grams = row.key !== 'calorias';
    const values = await readFoodLabelNumbers(source, row.values, scale, grams, worker, signal, grams ? ratio : undefined, standardMass);
    if (!grams) ratio = validRatio(values[0], values[1]);
    values.forEach((value, i) => {
      if (value !== undefined) columns[i].values[row.key] = String(value);
    });
  }
  if (missingVolume && ratio) {
    const [base, serving] = columns.map(column => column.values);
    const estimated = ratio * 100;
    const corroborates = LABEL_NUTRIENTS.slice(1).some(([key]) => Number(base[key]) > 0 &&
      Math.abs(Number(serving[key]) - Number(base[key]) * estimated / 100) <= .01);
    if (corroborates && Math.abs(estimated - Math.round(estimated)) <= .001) columns[1].suggestedAmount = Math.round(estimated);
  }
  return reading;
}
