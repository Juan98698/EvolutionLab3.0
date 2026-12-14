import { PSM, type Worker } from 'tesseract.js';
import { cellImage, cropLabel, deskewNumber, inkBands } from './foodLabelCellImage';
import { luminance, type LabelCell } from './foodLabelGridGeometry';

function numericParts(cell: HTMLCanvasElement, hasGrams: boolean, threshold: number, inset: number) {
  const { width, height } = cell;
  const { data } = cell.getContext('2d')!.getImageData(0, 0, width, height);
  const glyphs = inkBands(data, width, { left: 15, right: width - 15, top: inset, bottom: height - Math.min(inset, 16) }, threshold);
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
        const shade = luminance(data, (y * width + x) * 4) < threshold ? 0 : 255;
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

interface Candidate { value: number; reliable: boolean }

async function readDigits(worker: Worker, signal: AbortSignal, image: HTMLCanvasElement, grams: boolean, threshold = 120, inset = 20): Promise<Candidate | null> {
  const parts = numericParts(image, grams, threshold, inset);
  const digits: string[] = [];
  let reliable = true;
  for (const part of parts) {
    signal.throwIfAborted();
    await worker.setParameters({ tessedit_pageseg_mode: part.single ? PSM.SINGLE_CHAR : PSM.SINGLE_LINE, tessedit_char_whitelist: '0123456789<>≤≥' });
    let { data } = await worker.recognize(part.canvas);
    if (!data.text.trim() && part.single) ({ data } = await worker.recognize(part.grayscale()));
    const value = data.text.trim();
    if (!/^\d{1,6}$/.test(value) || (part.single && value.length !== 1)) return null;
    digits.push(value);
    reliable &&= data.confidence >= 45;
  }
  if (!digits.length || /^0\d/.test(digits[0])) return null;
  return { value: Number(digits.join('.')), reliable };
}

function choosePrintedPair(candidates: Candidate[][], ratio: number | undefined, standardMass: boolean, requirePair: boolean): (number | undefined)[] {
  const conflicting = ratio !== undefined && candidates.every(side => side.length > 0);
  if (ratio !== undefined) {
    // Integer grams may be independently rounded on each printed column.
    const tolerance = standardMass ? .5 * (1 + ratio) : .081;
    const matches = candidates[0].flatMap(a => candidates[1].filter(b => Math.abs(b.value - a.value * ratio) <= tolerance)
      .map(b => [a.value, b.value]));
    if (matches.length) return [0, 1].map(i => matches.every(pair => pair[i] === matches[0][i]) ? matches[0][i] : undefined);
  }
  // On very small ruled tables, a clipped digit or decimal can produce the
  // same wrong result on repeated passes. Keep both cells under review until
  // at least one pair of readings agrees with the printed scale.
  if (requirePair) return [undefined, undefined];
  return candidates.map((side, i) => {
    if (standardMass && conflicting && i === 1) return undefined;
    // When the scale disagrees, require a second observation of the actual cell.
    // Printed labels may round each column separately, so a ratio alone never supplies a value.
    const strong = new Set(side.filter(c => c.reliable && (!conflicting || side.some(other => other !== c && other.value === c.value))).map(c => c.value));
    return strong.size === 1 ? [...strong][0] : undefined;
  });
}

function hasVisibleInk(image: HTMLCanvasElement) {
  const { width, height } = image;
  const { data } = image.getContext('2d')!.getImageData(0, 0, width, height);
  let darkest = 255, lightest = 0;
  for (let y = 15; y < height - 15; y++) {
    for (let x = 15; x < width - 15; x++) {
      const shade = luminance(data, (y * width + x) * 4);
      darkest = Math.min(darkest, shade);
      lightest = Math.max(lightest, shade);
      if (lightest - darkest >= 35) return true;
    }
  }
  return false;
}

export async function readFoodLabelNumbers(source: HTMLCanvasElement, cells: [LabelCell, LabelCell], scale: number, grams: boolean,
  worker: Worker, signal: AbortSignal, ratio?: number, standardMass = false, compact = false): Promise<(number | undefined)[]> {
  const candidates: Candidate[][] = [[], []];
  const requirePair = compact && grams && standardMass;
  for (const [i, cell] of cells.entries()) {
    const first = await readDigits(worker, signal, cellImage(source, cell, scale, 95, 276), grams);
    if (first) candidates[i].push(first);
  }
  const initial = choosePrintedPair(candidates, ratio, standardMass, requirePair);
  if (initial.every(value => value !== undefined)) return initial;

  const straightened: HTMLCanvasElement[] = [];
  for (const [i, cell] of cells.entries()) {
    // When the columns have a known scale, either cell can explain a disagreement.
    if (ratio === undefined && initial[i] !== undefined) continue;
    const alternative = deskewNumber(source, cell, scale);
    if (!hasVisibleInk(alternative)) continue;
    straightened[i] = alternative;
    for (const threshold of [120, 155]) {
      const candidate = await readDigits(worker, signal, alternative, grams, threshold, 13);
      if (candidate) candidates[i].push(candidate);
    }
    signal.throwIfAborted();
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE, tessedit_char_whitelist: '' });
    const { data } = await worker.recognize(alternative);
    const printed = data.text.trim().match(grams ? /^(\d+(?:[.,]\d+)?)\s*(?:g|gr)$/i : /^(\d+(?:[.,]\d+)?)(?:\s*kcal)?$/i);
    if (printed && !/^0\d/.test(printed[1]) && data.confidence >= 55) {
      candidates[i].push({ value: Number(printed[1].replace(',', '.')), reliable: true });
    }
  }
  const retried = choosePrintedPair(candidates, ratio, standardMass, requirePair);
  if (requirePair && ratio !== undefined && retried.some(value => value === undefined)) {
    for (const [i, alternative] of straightened.entries()) {
      if (!alternative) continue;
      for (const threshold of [165, 175, 190]) {
        const candidate = await readDigits(worker, signal, alternative, grams, threshold, 16);
        if (candidate && !Number.isInteger(candidate.value)) candidates[i].push(candidate);
      }
      // Read a smaller view from the center of the cell. The explicit unit
      // and the other column both have to support this additional candidate.
      const { width, height } = alternative;
      const focused = cropLabel(alternative, { left: width * .26, right: width * .68, top: height * .13, bottom: height * .89 }, 1, .82);
      signal.throwIfAborted();
      await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE, tessedit_char_whitelist: '0123456789g.,' });
      const result = await worker.recognize(focused);
      const measured = result.data.text.trim().match(/^(0|[1-9]\d*)([.,]\d+)?\s*g$/);
      if (measured) candidates[i].push({ value: Number((measured[1] + (measured[2] ?? '')).replace(',', '.')), reliable: false });
    }
    return choosePrintedPair(candidates, ratio, standardMass, requirePair);
  }
  return retried;
}
