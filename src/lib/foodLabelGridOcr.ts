import { PSM, type Worker } from 'tesseract.js';
import { labelNutrient, readNutritionLabel, type NutritionLabelReading } from './nutritionLabel';

interface Box { left: number; top: number; right: number; bottom: number }
interface Cell extends Box { width: number; height: number; centerY: number }
type Row = [Cell, Cell, Cell];

function luminance(data: Uint8ClampedArray, index: number): number {
  return data[index] * .21 + data[index + 1] * .72 + data[index + 2] * .07;
}

// Solid borders divide a printed table into bright rectangles. Sample at a fixed size
// so looking for those rectangles has bounded memory and work on a phone.
function findCells(source: HTMLCanvasElement) {
  const sample = document.createElement('canvas');
  const scale = Math.min(1, 960 / Math.max(source.width, source.height));
  sample.width = Math.max(1, Math.round(source.width * scale));
  sample.height = Math.max(1, Math.round(source.height * scale));
  const { width, height } = sample;
  const context = sample.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(source, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  const light = new Uint8Array(width * height);
  for (let i = 0; i < light.length; i++) light[i] = +(luminance(data, i * 4) >= 135);

  const cells: Cell[] = [];
  function visit(index: number, queue: number[]) {
    if (!light[index]) return;
    light[index] = 0;
    queue.push(index);
  }
  for (let i = 0; i < light.length; i++) {
    if (!light[i]) continue;
    const queue: number[] = [];
    visit(i, queue);
    let left = width, top = height, right = 0, bottom = 0;
    for (let j = 0; j < queue.length; j++) {
      const index = queue[j];
      const x = index % width, y = Math.floor(index / width);
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
      if (x > 0) visit(index - 1, queue);
      if (x < width - 1) visit(index + 1, queue);
      visit(index - width, queue);
      visit(index + width, queue);
    }
    const w = right - left + 1, h = bottom - top + 1;
    if (w >= .10 * width && h >= .013 * height && queue.length >= .50 * w * h) {
      cells.push({ left, top, right, bottom, width: w, height: h, centerY: (top + bottom) / 2 });
    }
  }
  return { cells, scale };
}

function aligned(a: Cell, b: Cell) {
  return Math.abs(a.left - b.left) < .15 * b.width && Math.abs(a.right - b.right) < .15 * b.width;
}

function findGrid(cells: Cell[]) {
  // A usable grid repeats a label column and two separate value columns on several rows.
  if (cells.length < 8 || cells.length > 70) return;
  const rows: Row[] = [];
  for (const first of cells) {
    const sameRow = cells.filter(cell => cell.left > first.right &&
      Math.abs(cell.centerY - first.centerY) <= .26 * Math.min(first.height, cell.height) &&
      cell.height >= first.height * .65 && cell.height <= first.height * 1.6).sort((a, b) => a.left - b.left);
    for (let i = 1; i < sameRow.length; i++) {
      const left = sameRow[i - 1], right = sameRow[i];
      if (first.width >= left.width && right.width >= left.width / 1.5 && right.width <= left.width * 1.5 &&
        left.left - first.right <= .25 * left.width && right.left > left.right && right.left - left.right <= .25 * left.width) {
        rows.push([first, left, right]);
      }
    }
  }
  let body: Row[] = [];
  for (const row of rows) {
    const group = rows.filter(peer => peer.every((cell, i) => aligned(cell, row[i])));
    if (group.length > body.length) body = group;
  }
  if (body.length < 2) return;
  body.sort((a, b) => a[0].top - b[0].top);
  const first = body[0];
  const caption = cells.filter(cell => cell.bottom < first[0].centerY && first[0].top - cell.bottom < .6 * first[0].height &&
    aligned(cell, first[0])).sort((a, b) => b.bottom - a.bottom)[0];
  if (!caption) return;
  const aboveBody = (column: Cell) => cells.filter(cell => aligned(cell, column) && cell.top >= caption.top - 4 &&
    cell.bottom <= caption.bottom + 5).sort((a, b) => a.top - b.top);
  const left = aboveBody(first[1]), right = aboveBody(first[2]);
  if (left.length !== 2 || right.length !== 2) return;
  return { caption, headings: [left[0], right[0]], rows: [[caption, left[1], right[1]] as Row, ...body] };
}

function cellImage(source: HTMLCanvasElement, box: Box, scale: number, targetHeight: number, targetWidth: number) {
  const width = box.right - box.left - 2, height = box.bottom - box.top - 2;
  const factor = Math.min(targetHeight / height, targetWidth / width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * factor) + 24;
  canvas.height = Math.ceil(height * factor) + 24;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.fillStyle = 'white';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.filter = 'grayscale(1) contrast(1.5)';
  context.drawImage(source, (box.left + 1) / scale, (box.top + 1) / scale, width / scale, height / scale,
    12, 12, width * factor, height * factor);
  return canvas;
}

function numericParts(cell: HTMLCanvasElement, hasGrams: boolean) {
  const { width, height } = cell;
  const { data } = cell.getContext('2d')!.getImageData(0, 0, width, height);
  const bands: (Box & { pixels: number })[] = [];
  for (let x = 15; x < width - 15; x++) {
    let top = height, bottom = 0, pixels = 0;
    for (let y = 20; y < height - 16; y++) {
      if (luminance(data, (y * width + x) * 4) >= 120) continue;
      top = Math.min(y, top); bottom = Math.max(y, bottom); pixels++;
    }
    if (pixels === 0) continue;
    const last = bands.at(-1);
    if (last && x - last.right === 1) {
      last.right = x; last.top = Math.min(top, last.top); last.bottom = Math.max(bottom, last.bottom); last.pixels += pixels;
    } else bands.push({ left: x, right: x, top, bottom, pixels });
  }
  const glyphs = bands.filter(band => band.pixels >= 5 && band.right > band.left);
  const last = glyphs.at(-1), previous = glyphs.slice(0, -1);
  // The separately printed 'g' extends below the digits. Exclude it before numeric OCR.
  if (hasGrams && last && previous.length && last.bottom - Math.max(...previous.map(glyph => glyph.bottom)) > 7) glyphs.pop();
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
    return { canvas, single: group.length === 1 };
  });
}

export async function readRuledFoodLabel(source: HTMLCanvasElement, worker: Worker, signal: AbortSignal): Promise<NutritionLabelReading | null> {
  const { cells, scale } = findCells(source);
  const grid = findGrid(cells);
  if (!grid) return null;
  async function read(image: HTMLCanvasElement) {
    signal.throwIfAborted();
    return (await worker.recognize(image)).data;
  }
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });
  const headings: string[] = [];
  for (const cell of grid.headings) {
    const result = await read(cellImage(source, cell, scale, 95, 276));
    headings.push(result.text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
  }
  const bases = headings.map(text => {
    const quantity = text.match(/\b100\s*(m[il1]|gr?)(?=\s|[|.]|$)/);
    if (quantity) return `Por 100 ${quantity[1].startsWith('m') ? 'ml' : 'g'}`;
    if (/\bpor\s+porci?o[nr]\b/.test(text)) return 'Por porción';
    return '';
  });
  if (!bases.every(Boolean) || bases[0] === bases[1]) return null;

  const { caption } = grid;
  const sizeLine = { left: caption.left + 4, right: grid.headings[1].right, top: caption.top - .58 * caption.height,
    bottom: caption.top - .22 * caption.height };
  // In serving labels a stray “9” after a space is a common reading of the unit glyph “g”.
  const normalizeSize = (text: string) => text.replace(/(\(\d+(?:[.,]\d+)?)\s+9(?=\s*\))/g, '$1 g');
  let portion = sizeLine.top > 0 ? normalizeSize((await read(cellImage(source, sizeLine, scale, 95, 1000))).text) : '';
  if (sizeLine.top > 0 && !/\b\d+(?:[.,]\d+)?\s*(?:g|gr|gramos?|ml|mililitros?)\b/i.test(portion)) {
    const tighter = { ...sizeLine, left: caption.left + .08 * caption.width, top: caption.top - .51 * caption.height,
      right: sizeLine.right - .09 * (sizeLine.right - sizeLine.left) };
    portion = normalizeSize((await read(cellImage(source, tighter, scale, 105, 1080))).text);
  }
  const recognized: { name: string; values: [Cell, Cell]; grams: boolean }[] = [];
  for (const [title, left, right] of grid.rows.slice(0, 12)) {
    const titleBox = title === caption ? { ...title, bottom: grid.headings[0].bottom } : title;
    const name = (await read(cellImage(source, titleBox, scale, 95, 660))).text.trim();
    const nutrient = labelNutrient(name);
    if (nutrient) recognized.push({ name, values: [left, right], grams: nutrient !== 'calorias' });
  }
  const lines = [portion, bases.join(' | ')];
  for (const row of recognized) {
    const values: string[] = [];
    for (const cell of row.values) {
      const parts = numericParts(cellImage(source, cell, scale, 95, 276), row.grams);
      const digits: string[] = [];
      for (const part of parts) {
        signal.throwIfAborted();
        await worker.setParameters({ tessedit_pageseg_mode: part.single ? PSM.SINGLE_CHAR : PSM.SINGLE_LINE,
          tessedit_char_whitelist: '0123456789<>≤≥' });
        const data = await read(part.canvas);
        const text = data.text.trim();
        if (data.confidence < 45 || !/^\d{1,6}$/.test(text)) { digits.length = 0; break; }
        digits.push(text);
      }
      values.push(digits.join('.'));
    }
    if (values.every(Boolean)) lines.push(`${row.name} ${values.join(' | ')}`);
  }
  return readNutritionLabel(lines.join('\n'));
}
