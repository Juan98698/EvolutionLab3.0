import { PSM, type Block, type Worker } from 'tesseract.js';
import { luminance, type findFoodLabelGrid, type LabelBox, type LabelCell } from './foodLabelGridGeometry';
import { cellImage, cropLabel, deskewNumber, inkBands, isolateRowName, widen } from './foodLabelCellImage';
import { emphasizeLabelInk } from './foodLabelLighting';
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
  const opening = token.startsWith('('), closing = token.endsWith(')');
  const matches = (region: LabelBox, threshold: number) => {
    const bands = inkBands(data, width, region, threshold);
    if (bands.length !== amount.length + Number(opening) + Number(closing) + 1) return false;
    const start = opening ? 1 : 0;
    const digits = bands.slice(start, start + amount.length);
    const unit = bands[start + amount.length];
    const top = Math.min(...digits.map(digit => digit.top));
    const bottom = Math.max(...digits.map(digit => digit.bottom));
    const digitHeight = bottom - top;
    return digitHeight > 0 && unit.top - top > digitHeight * .18 && unit.bottom - bottom > digitHeight * .16;
  };
  // Recheck without the border when a rule above the word joins the g to the
  // closing parenthesis. The top and baseline comparison still applies.
  const trimmed = { ...box, top: box.top + Math.round((box.bottom - box.top) * .10) };
  return [box, trimmed].some(region => [120, 135].every(threshold => matches(region, threshold)));
}

function recoverServingGrams(text: string, blocks: Block[] | null, canvas: HTMLCanvasElement): string {
  const measure = /\b\d+[ \t]+(?:cucharas?[ \t]+medidoras?|cucharadas?|unidad(?:es)?|tajadas?|rebanadas?|piezas?)[ \t]*(\((\d{1,4})[ \t]*[9q]\))(?=\s|[.,;]|$)/i;
  const match = text.match(measure);
  if (!match) return text;
  const [, token, amount] = match;
  return hasPrintedGram(token, amount, blocks, canvas) ? text.replace(measure, phrase => phrase.replace(token, `(${amount} g)`)) : text;
}

function servingCrop(source: HTMLCanvasElement, box: LabelBox, scale: number, bounds: [number, number, number, number], zoomX: number, zoomY: number) {
  const [left, top, right, bottom] = bounds;
  const w = box.right - box.left, h = box.bottom - box.top;
  return cropLabel(source, { left: (box.left + w * left) / scale, right: (box.left + w * right) / scale,
    top: (box.top + h * top) / scale, bottom: (box.top + h * bottom) / scale }, zoomX, zoomY);
}

function mainInkRows(image: ImageData, left: number, right: number, top: number, bottom: number, threshold: number) {
  if (right <= left || bottom <= top) return null;
  const rows = new Uint16Array(bottom - top);
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) if (luminance(image.data, (y * image.width + x) * 4) < threshold) rows[y - top]++;
  }
  const minInk = Math.max(2, Math.floor(Math.max(...rows) * .18));
  let start = 0;
  let longest: [number, number] | null = null;
  for (let y = 0; y <= rows.length; y++) {
    if (rows[y] >= minInk) continue;
    if (y > start && (!longest || y - start > longest[1] - longest[0])) longest = [start, y];
    start = y + 1;
  }
  return longest;
}

function hasCompactGram(token: string, amount: string, blocks: Block[] | null, canvas: HTMLCanvasElement) {
  const word = blocks?.flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines.flatMap(line => line.words)))
    .find(word => word.text === token);
  if (!word || word.symbols.length !== token.length) return false;
  const start = Number(token.startsWith('('));
  const digits = word.symbols.slice(start, start + amount.length);
  const left = digits.at(-1)?.bbox.x1;
  const right = word.symbols.at(-1)?.bbox.x0;
  if (left === undefined || right === undefined || right <= left) return false;
  const image = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
  // Inspect continuous strokes separately from specks and text on the next
  // line. OCR sometimes gives the unit the bounding box of the entire word.
  return [147, 155].every(threshold => {
    const bounds = (x0: number, x1: number) => mainInkRows(image, x0, x1, word.bbox.y0, word.bbox.y1, threshold);
    const spans = digits.map(symbol => bounds(symbol.bbox.x0, symbol.bbox.x1));
    const unit = bounds(left, right);
    if (!unit || !spans.every(span => span !== null)) return false;
    const top = Math.min(...spans.map(span => span[0])), bottom = Math.max(...spans.map(span => span[1]));
    const height = bottom - top;
    return height >= 10 && unit[0] - top > height * .18 && unit[1] - bottom > height * .16;
  });
}

async function readServingWeight(source: HTMLCanvasElement, box: LabelBox, scale: number, worker: Worker, signal: AbortSignal, compact: boolean) {
  // Isolate the weight at the far end of the serving-size line. Keeping the
  // original contrast separates the descender from the nearby table rule.
  const bounds: [number, number, number, number] = compact ? [.61, .49, .76, .79] : [.74, .66, .89, .84];
  const image = servingCrop(source, box, scale, bounds, 5, compact ? 4.5 : 3.6);
  signal.throwIfAborted();
  await worker.setParameters({ tessedit_pageseg_mode: compact ? PSM.SINGLE_LINE : PSM.SINGLE_WORD,
    tessedit_char_whitelist: compact ? '0123456789g()' : '0123456789 mlgr()' });
  const { data } = await worker.recognize(image, {}, { text: true, blocks: true });
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE, tessedit_char_whitelist: '' });
  const token = data.text.trim();
  if (data.confidence < 55) return undefined;
  const printed = token.match(/^\(?\s*(\d{1,4})\s*g\s*\)$/i);
  if (printed) return printed[1];
  const ambiguous = token.match(/^\(?(\d{1,4})\s*9\)$/);
  return ambiguous && (hasPrintedGram(token, ambiguous[1], data.blocks, image) ||
    (compact && hasCompactGram(token, ambiguous[1], data.blocks, image))) ? ambiguous[1] : undefined;
}

async function readServingThroughGlare(source: HTMLCanvasElement, box: LabelBox, scale: number, worker: Worker, signal: AbortSignal) {
  const digits = servingCrop(source, box, scale, [.751, .465, .862, .718], 5, 4.5);
  const suffix = servingCrop(source, box, scale, [.75, .465, .951, .749], 5, 4.5);
  const read = async (image: HTMLCanvasElement, mode: PSM) => {
    signal.throwIfAborted();
    await worker.setParameters({ tessedit_pageseg_mode: mode, tessedit_char_whitelist: '0123456789ml()' });
    const { data } = await worker.recognize(image);
    return data.confidence >= 45 ? data.text.trim() : '';
  };
  const first = await read(emphasizeLabelInk(digits, 1, 10), PSM.RAW_LINE);
  if (!/^\d{1,4}$/.test(first)) return undefined;
  const second = await read(emphasizeLabelInk(digits, 2, 13, 9), PSM.SINGLE_LINE);
  if (first !== second) return undefined;
  const unit = await read(emphasizeLabelInk(suffix, 'redInk', 10), PSM.SINGLE_LINE);
  return /^ml\)?$/i.test(unit) ? Number(first) : undefined;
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
  let householdMeasure: string | undefined;
  function considerServing(text: string) {
    // An unreadable portion on a powder label cannot be deduced from the volume of the prepared drink.
    hasLiquidServingMeasure ||= /porci[oó]n[^\n]*\bvas[ou]s?\b/i.test(text);
    const measure = grid.compact ? /\bporci?[oó]n[ \t]*:[ \t]*(\d+[ \t]+unidad(?:es)?)\b/i
      : /\bporci[oó]n[ \t]*:[ \t]*(\d+[ \t]+cucharadas?)\b/i;
    householdMeasure ??= text.match(measure)?.[1];
    if (includesServing(text)) portion = text;
  }
  if (grid.servingBox) {
    const servingImage = cellImage(source, grid.servingBox, scale, 190, 1250);
    considerServing(await readServing(servingImage));
    if (!portion) considerServing(await readServing(widen(servingImage, 2)));
  }
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });
  if (!portion && grid.compact && grid.servingBox) {
    const focused = servingCrop(source, grid.servingBox, scale, [.04, .43, .90, .74], 5, 4.5);
    considerServing((await readServing(focused)).replace(/\bporc[oó]n\b/i, 'porción'));
  }
  if (sizeLine.top > 0 && !portion) considerServing(await readServing(cellImage(source, sizeLine, scale, 95, 1000)));
  if (sizeLine.top > 0 && !portion) {
    const tighter = { ...sizeLine, left: caption.left + .08 * caption.width, top: caption.top - .51 * caption.height,
      right: sizeLine.right - .09 * (sizeLine.right - sizeLine.left) };
    considerServing(await readServing(cellImage(source, tighter, scale, 105, 1080)));
  }
  if (!portion && grid.servingBox && householdMeasure) {
    const amount = await readServingWeight(source, grid.servingBox, scale, worker, signal, grid.compact);
    if (amount) considerServing(`Tamaño de porción: ${householdMeasure} (${amount} g)`);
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
    let nutrient = labelNutrient(name);
    if (!nutrient && grid.compact) {
      const deskewed = deskewNumber(source, label, scale);
      const focused = isolateRowName(deskewed, false);
      if (focused) nutrient = labelNutrient((await read(focused)).text.trim());
      if (!nutrient) {
        const narrow = isolateRowName(deskewed, true);
        const text = narrow ? (await read(narrow)).text.trim() : '';
        nutrient = labelNutrient(text);
        // The small-font abbreviation is often recognized without its period.
        if (!nutrient && /^ca(?:rb\.?|n)\s+total$/i.test(text)) nutrient = 'carbohidratos';
      }
    }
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
    const values = await readFoodLabelNumbers(source, row.values, scale, grams, worker, signal, grams ? ratio : undefined, standardMass, grid.compact);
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
    if (corroborates && Math.abs(estimated - Math.round(estimated)) <= .001) {
      const rounded = Math.round(estimated);
      const printed = grid.servingBox ? await readServingThroughGlare(source, grid.servingBox, scale, worker, signal) : undefined;
      // A ratio can confirm an independently read amount. It never provides
      // digits or units for an automatic field.
      if (printed === rounded) {
        columns[1].label = `Por porción (${printed} ml)`;
        Object.assign(columns[1].values, { cantidad_base: String(printed), unidad: 'ml' });
        return reading;
      }
      columns[1].suggestedAmount = rounded;
      if (grid.servingBox) {
        // Keep the source pixels with the estimate so the user can verify the
        // measurement without switching between the form and the full photo.
        const detail = servingCrop(source, grid.servingBox, scale, [.32, .28, 1, .80], 2, 2);
        columns[1].servingDetail = detail.toDataURL();
      }
    }
  }
  return reading;
}
