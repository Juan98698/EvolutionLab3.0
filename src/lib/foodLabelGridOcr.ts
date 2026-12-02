import { PSM, type Block, type Worker } from 'tesseract.js';
import { edgeHeight, findFoodLabelGrid, luminance, type LabelBox, type LabelCell } from './foodLabelGridGeometry';
import { LABEL_NUTRIENTS, labelNutrient, readNutritionLabel, type NutritionLabelReading } from './nutritionLabel';

function cellImage(source: HTMLCanvasElement, box: LabelBox | LabelCell, scale: number, targetHeight: number, targetWidth: number) {
  const width = box.right - box.left - 2;
  const cell = 'topEdge' in box ? box : null;
  const curved = cell && Math.max(...cell.topEdge) - Math.min(...cell.topEdge) > cell.height * .12 ? cell : null;
  const middle = curved && edgeHeight(curved, .5);
  const height = Math.max(1, middle ? middle.bottom - middle.top - 2 : box.bottom - box.top - 2);
  const factor = Math.min(targetHeight / height, targetWidth / width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * factor) + 24;
  canvas.height = Math.ceil(height * factor) + 24;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.fillStyle = 'white';
  context.fillRect(0, 0, canvas.width, canvas.height);
  if (!curved) {
    context.drawImage(source, (box.left + 1) / scale, (box.top + 1) / scale, width / scale, height / scale,
      12, 12, width * factor, height * factor);
  } else {
    // Straighten each vertical strip using the cell surface, excluding the printed rules.
    for (let x = 1; x <= width; x++) {
      const top = curved.topEdge[x] + 1, bottom = curved.bottomEdge[x] - 1;
      if (bottom <= top) continue;
      context.drawImage(source, (box.left + x) / scale, top / scale, 1 / scale, (bottom - top) / scale,
        12 + (x - 1) * factor, 12, factor + .22, height * factor);
    }
  }
  // Apply the same contrast in browsers where canvas filters are unavailable.
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const shade = (luminance(pixels.data, i) - 127.5) * 1.5 + 127.5;
    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = shade;
  }
  context.putImageData(pixels, 0, 0);
  return canvas;
}

function inkBands(data: Uint8ClampedArray, width: number, box: LabelBox, threshold: number) {
  const bands: (LabelBox & { pixels: number })[] = [];
  for (let x = box.left; x < box.right; x++) {
    let top = box.bottom, bottom = 0, pixels = 0;
    for (let y = box.top; y < box.bottom; y++) {
      if (luminance(data, (y * width + x) * 4) >= threshold) continue;
      top = Math.min(y, top); bottom = Math.max(y, bottom); pixels++;
    }
    if (pixels === 0) continue;
    const last = bands.at(-1);
    if (last && x - last.right === 1) {
      last.right = x; last.top = Math.min(top, last.top); last.bottom = Math.max(bottom, last.bottom); last.pixels += pixels;
    } else bands.push({ left: x, right: x, top, bottom, pixels });
  }
  return bands.filter(band => band.pixels >= 5 && band.right > band.left);
}

function recoverScoopGrams(text: string, blocks: Block[] | null, canvas: HTMLCanvasElement): string {
  const measure = /\b\d+\s+cucharas?\s+medidoras?\s*(\((\d{1,4})9\))\s+en\s+\d+(?:[.,]\d+)?\s*ml\s+de\s+agua\b/i;
  const match = text.match(measure);
  if (!match) return text;
  const [, token, amount] = match;
  const words = blocks?.flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines.flatMap(line => line.words)));
  const word = words?.find(candidate => candidate.text === token);
  if (!word) return text;
  const { x0, x1, y0, y1 } = word.bbox;
  const { width, height } = canvas;
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, width, height);
  const box = { left: x0, right: x1, top: Math.max(0, y0 - 3), bottom: Math.min(height, y1 + 3) };
  // A lowercase printed g has a lower top and a descender. A digit 9 shares
  // the number's height and baseline. Check the printed shape at both contrasts.
  const endsInGrams = [120, 135].every(threshold => {
    const bands = inkBands(data, width, box, threshold);
    if (bands.length !== amount.length + 3) return false;
    const digits = bands.slice(1, -2);
    const unit = bands[bands.length - 2];
    const top = Math.min(...digits.map(digit => digit.top));
    const bottom = Math.max(...digits.map(digit => digit.bottom));
    const digitHeight = bottom - top;
    return digitHeight > 0 && unit.top - top > digitHeight * .18 && unit.bottom - bottom > digitHeight * .16;
  });
  return endsInGrams ? text.replace(measure, phrase => phrase.replace(token, `(${amount} g)`)) : text;
}

function numericParts(cell: HTMLCanvasElement, hasGrams: boolean) {
  const { width, height } = cell;
  const { data } = cell.getContext('2d')!.getImageData(0, 0, width, height);
  const glyphs = inkBands(data, width, { left: 15, right: width - 15, top: 20, bottom: height - 16 }, 120);
  const last = glyphs.at(-1), previous = glyphs.slice(0, -1);
  // The unit sits lower than the digits even if its descender is clipped by a rule.
  if (hasGrams && last && previous.length) {
    const top = Math.min(...previous.map(glyph => glyph.top)), bottom = Math.max(...previous.map(glyph => glyph.bottom));
    const numericHeight = bottom - top;
    if (last.bottom - last.top > .55 * numericHeight && (last.top - top > .18 * numericHeight || last.bottom - bottom > .13 * numericHeight)) glyphs.pop();
  }
  if (glyphs.length === 0) return [];

  const fontHeight = Math.max(...glyphs.map(glyph => glyph.bottom - glyph.top));
  // Keep a visible decimal dot or comma even if OCR omits it from the number.
  const marks = glyphs.flatMap((glyph, i) => i > 0 && i < glyphs.length - 1 && glyph.bottom - glyph.top < .35 * fontHeight &&
    glyph.top > glyphs[0].top + .5 * fontHeight ? [i] : []);
  if (marks.length > 1) return [];
  const groups = marks.length ? [glyphs.slice(0, marks[0]), glyphs.slice(marks[0] + 1)] : [glyphs];
  return groups.map(group => {
    const left = group[0].left, right = group[group.length - 1].right;
    const top = Math.min(...group.map(glyph => glyph.top)), bottom = Math.max(...group.map(glyph => glyph.bottom));
    const canvas = document.createElement('canvas');
    canvas.width = right - left + 37; canvas.height = bottom - top + 37;
    const context = canvas.getContext('2d')!;
    const output = context.createImageData(canvas.width, canvas.height);
    output.data.fill(255);
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const shade = luminance(data, (y * width + x) * 4) < 120 ? 0 : 255;
        const at = ((y - top + 18) * canvas.width + x - left + 18) * 4;
        output.data[at] = output.data[at + 1] = output.data[at + 2] = shade;
      }
    }
    context.putImageData(output, 0, 0);
    return {
      canvas,
      single: group.length === 1,
      grayscale: () => {
        const retry = document.createElement('canvas');
        retry.width = canvas.width;
        retry.height = canvas.height;
        const gray = retry.getContext('2d')!;
        gray.fillStyle = 'white';
        gray.fillRect(0, 0, retry.width, retry.height);
        gray.drawImage(cell, left - 2, top - 2, right - left + 5, bottom - top + 5, 16, 16, right - left + 5, bottom - top + 5);
        return retry;
      },
    };
  });
}

export async function readRuledFoodLabel(source: HTMLCanvasElement, worker: Worker, signal: AbortSignal): Promise<NutritionLabelReading | null> {
  const grid = findFoodLabelGrid(source);
  if (!grid) return null;
  const { scale } = grid;
  async function read(image: HTMLCanvasElement) {
    signal.throwIfAborted();
    return (await worker.recognize(image)).data;
  }
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
  const headings: string[] = [];
  for (const cell of grid.header) {
    const result = await read(cellImage(source, cell, scale, 95, 276));
    headings.push(result.text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
  }
  const bases = headings.map(text => {
    const prepared = /preparad[oa]/.test(text);
    const quantity = text.match(/\b100\s*(m[il1]|gr?)(?=\s|[|.]|$)/);
    if (quantity) return `Por 100 ${quantity[1].startsWith('m') ? 'ml' : 'g'}${prepared ? ' preparados' : ''}`;
    if (/\bp[oe]r\s*p[oe]rci?o[nr]?\b/.test(text)) return prepared ? 'Por porción preparada' : 'Por porción';
    return '';
  });
  if (!bases.every(Boolean) || bases[0] === bases[1]) return null;

  const { caption } = grid;
  const sizeLine = { left: caption.left + 4, right: grid.header[1].right, top: caption.top - .58 * caption.height,
    bottom: caption.top - .22 * caption.height };
  const includesServing = (text: string) => /porci[oó]n[^\r\n]*\b\d+(?:[.,]\d+)?\s*(?:g|gr|gramos?|ml|mililitros?)\b/i.test(text);
  let portion = '';
  if (grid.servingBox) {
    signal.throwIfAborted();
    const servingImage = cellImage(source, grid.servingBox, scale, 190, 1250);
    const { data } = await worker.recognize(servingImage, {}, { text: true, blocks: true });
    portion = recoverScoopGrams(data.text, data.blocks, servingImage);
  }
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });
  if (sizeLine.top > 0 && !includesServing(portion)) portion = (await read(cellImage(source, sizeLine, scale, 95, 1000))).text;
  if (sizeLine.top > 0 && !includesServing(portion)) {
    const tighter = { ...sizeLine, left: caption.left + .08 * caption.width, top: caption.top - .51 * caption.height,
      right: sizeLine.right - .09 * (sizeLine.right - sizeLine.left) };
    portion = (await read(cellImage(source, tighter, scale, 105, 1080))).text;
  }
  const captionBox = { left: caption.left, top: caption.top, right: caption.right, bottom: grid.header[0].bottom };
  const captionText = (await read(cellImage(source, captionBox, scale, 95, 660))).text.trim();
  if (labelNutrient(captionText) !== 'calorias') return null;
  const recognized: { name: string; values: [LabelCell, LabelCell]; grams: boolean }[] = [
    { name: LABEL_NUTRIENTS[0][1], values: grid.energy, grams: false },
  ];
  const seen = new Set(['calorias']);
  for (const { label, values } of grid.rows) {
    const name = (await read(cellImage(source, label, scale, 95, 660))).text.trim();
    const nutrient = labelNutrient(name);
    if (!nutrient || seen.has(nutrient)) continue;
    recognized.push({ name: LABEL_NUTRIENTS.find(([key]) => key === nutrient)![1], values, grams: true });
    seen.add(nutrient);
    if (seen.size === 4) break;
  }
  const lines = [portion, bases.join(' | ')];
  let preparedRatio: number | undefined;
  for (const row of recognized) {
    const values: string[] = [];
    let lowConfidence = false;
    for (const cell of row.values) {
      const parts = numericParts(cellImage(source, cell, scale, 95, 276), row.grams);
      const digits: string[] = [];
      for (const part of parts) {
        signal.throwIfAborted();
        await worker.setParameters({ tessedit_pageseg_mode: part.single ? PSM.SINGLE_CHAR : PSM.SINGLE_LINE,
          tessedit_char_whitelist: '0123456789<>≤≥' });
        let data = await read(part.canvas);
        let text = data.text.trim();
        if (part.single && !text) {
          data = await read(part.grayscale());
          text = data.text.trim();
        }
        if (!/^\d{1,6}$/.test(text) || (part.single && text.length !== 1)) { digits.length = 0; break; }
        lowConfidence ||= data.confidence < 45;
        digits.push(text);
      }
      values.push(digits.join('.'));
    }
    if (!values.every(Boolean)) continue;
    const [first, second] = values.map(Number);
    if (!row.grams && !lowConfidence && bases.every(base => /preparad/.test(base)) && first > 0 && second / first >= .25 && second / first <= 8) {
      preparedRatio = second / first;
    }
    // Both numbers must be printed and independently read. In a prepared table
    // the energy columns can corroborate a faint digit through their scaling ratio.
    const agrees = preparedRatio !== undefined && Math.abs(second - first * preparedRatio) <= .081;
    if (!lowConfidence || agrees) lines.push(`${row.name} ${values.join(' | ')}`);
  }
  return readNutritionLabel(lines.join('\n'));
}
