import { createWorker, OEM, PSM } from 'tesseract.js';
import workerPath from 'tesseract.js/dist/worker.min.js?url';
import corePath from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url';
import { FOOD_OCR_LANGUAGE_DIRECTORY } from './foodOcrAssets';
import { columnBasis, labelNutrient, LABEL_NUTRIENTS, readNutritionLabel, readTextNutritionLabel, type NutritionLabelReading } from './nutritionLabel';
import { readRuledFoodLabel } from './foodLabelGridOcr';
import { findFoodLabelGrid, type LabelBox } from './foodLabelGridGeometry';
import { cropLabel } from './foodLabelCellImage';
import { normalizeLabelLighting } from './foodLabelLighting';
import { labelCanvas } from './foodLabelCanvas';
import type { Block } from 'tesseract.js';

function rowsFromBlocks(blocks: Block[]): string {
  const lines = blocks.flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines));
  const rows: (typeof lines)[] = [];
  const middle = (line: (typeof lines)[number]) => (line.bbox.y0 + line.bbox.y1) / 2;
  for (const line of lines.sort((a, b) => middle(a) - middle(b))) {
    const row = rows.at(-1);
    const first = row?.[0];
    if (row && first && Math.abs(middle(line) - middle(first)) <= Math.min(line.bbox.y1 - line.bbox.y0, first.bbox.y1 - first.bbox.y0) / 2) {
      row.push(line);
    } else rows.push([line]);
  }
  return rows.map(row => row.sort((a, b) => a.bbox.x0 - b.bbox.x0).map(line => line.text.trim()).join(' | ')).join('\n');
}

function detectedNutrients(result: NutritionLabelReading): number {
  const detected = (values: NutritionLabelReading['values']) => LABEL_NUTRIENTS.filter(([key]) => values[key] !== undefined).length;
  return Math.max(detected(result.values), ...(result.columns ?? []).map(column => detected(column.values)));
}

function textFields(result: NutritionLabelReading) {
  return (result.columns?.map(column => column.values) ?? [result.values]).reduce((total, values) =>
    total + Number(Boolean(values.cantidad_base && values.unidad)) + LABEL_NUTRIENTS.filter(([key]) => values[key] !== undefined).length, 0);
}

function textPanels(canvas: HTMLCanvasElement, blocks: Block[]) {
  const lines = blocks.flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines));
  const headings = lines.filter(line => /\bnutricional\b/i.test(line.text));
  const panels = [];
  for (const heading of headings) {
    const { x0, x1, y0, y1 } = heading.bbox;
    if (!/\b100\s*(?:[gq9]|m[li])\b/i.test(heading.text)) continue;
    const height = y1 - y0;
    const portion = headings.find(line => line.bbox.y0 > y1 && Math.abs(line.bbox.x0 - x0) < height * 1.5 && /\bporci[oó]n\b/i.test(line.text));
    if (!portion) continue;
    const bottom = Math.min(canvas.height, portion.bbox.y1 + (portion.bbox.y0 - y0) * 1.35);
    const aligned = lines.filter(line => line.bbox.y0 >= y0 && line.bbox.y1 <= bottom && Math.abs(line.bbox.x0 - x0) < height * 1.5);
    const right = Math.max(x1, ...aligned.map(line => line.bbox.x1));
    const box = { left: Math.max(0, x0 - height * .6), top: Math.max(0, y0 - height * .5), right: Math.min(canvas.width, right + height * .6), bottom };
    const text = aligned.sort((a, b) => a.bbox.y0 - b.bbox.y0).map(line => line.text.trim()).join('\n');
    panels.push({ box, text });
    if (panels.length === 2) break;
  }
  return panels;
}

async function withLabelWorker<Result>(signal: AbortSignal,
  read: (worker: Awaited<ReturnType<typeof createWorker>>, interrupted: Promise<never>) => Promise<Result>): Promise<Result> {
  signal.throwIfAborted();

  let stop: () => void = () => undefined;
  let fail: (reason: unknown) => void = () => undefined;
  const interrupted = new Promise<never>((_resolve, reject) => {
    fail = reject;
    stop = () => reject(signal.reason);
    signal.addEventListener('abort', stop, { once: true });
  });
  const creatingWorker = createWorker('spa', OEM.LSTM_ONLY, {
    corePath, workerPath, langPath: FOOD_OCR_LANGUAGE_DIRECTORY, workerBlobURL: false, cacheMethod: 'none', errorHandler: fail,
  });
  try {
    const worker = await Promise.race([creatingWorker, interrupted]);
    await Promise.race([worker.setParameters({ preserve_interword_spaces: '1' }), interrupted]);
    return await read(worker, interrupted);
  } finally {
    signal.removeEventListener('abort', stop);
    void creatingWorker.then(worker => worker.terminate()).catch(() => undefined);
  }
}

export function locateFoodLabelText(canvas: HTMLCanvasElement, signal: AbortSignal): Promise<LabelBox | undefined> {
  return withLabelWorker(signal, async (worker, interrupted) => {
    await Promise.race([worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT }), interrupted]);
    const { data } = await Promise.race([worker.recognize(canvas, {}, { blocks: true }), interrupted]);
    const lines = (data.blocks ?? []).flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines));
    const nutrients = lines.map(line => ({ key: labelNutrient(line.text), box: line.bbox })).filter(line => line.key);
    if (nutrients.length < 3 || new Set(nutrients.map(line => line.key)).size !== nutrients.length) return undefined;

    const boxes = nutrients.map(line => line.box).sort((a, b) => a.y0 - b.y0);
    const top = boxes[0].y0;
    const bottom = Math.max(...boxes.map(box => box.y1));
    const left = Math.min(...boxes.map(box => box.x0));
    const right = Math.max(...boxes.map(box => box.x1));
    const heights = boxes.map(box => box.y1 - box.y0).sort((a, b) => a - b);
    const lineHeight = heights[Math.floor(heights.length / 2)];
    if (boxes.some((box, index) => box.x0 - left > 3 * lineHeight ||
      (index > 0 && box.y0 - boxes[index - 1].y1 > 6 * lineHeight))) return undefined;

    // The serving details may sit above the macros, and values can occupy a separate column.
    for (const { text, bbox } of lines) {
      if (bbox.y1 < top - 6 * lineHeight || bbox.y0 > bottom || bbox.x0 < left - lineHeight || bbox.x0 > right + 3 * lineHeight) continue;
      const value = text.trim();
      if (/^(?:informaci[oó]n nutricional|tabla nutricional|nutrition facts|(?:tama[ñn]o|n[úu]mero) de porci[oó]n|serving size|(?:por|per)\s+(?:\d|porci[oó]n|serving))/i.test(value) ||
        /^(?:[<>≤≥]\s*)?\d[\d., ]*(?:kcal|kj|mg|ml|g|%)?$/i.test(value)) boxes.push(bbox);
    }
    const margin = lineHeight / 3;
    return {
      top: Math.max(0, Math.floor(Math.min(...boxes.map(box => box.y0)) - margin)),
      bottom: Math.min(canvas.height, Math.ceil(Math.max(...boxes.map(box => box.y1)) + margin)),
      left: Math.max(0, Math.floor(Math.min(...boxes.map(box => box.x0)) - margin)),
      right: Math.min(canvas.width, Math.ceil(Math.max(...boxes.map(box => box.x1)) + margin)),
    };
  });
}

export async function recognizeFoodLabel(photo: File, signal: AbortSignal, onPartial?: (result: NutritionLabelReading) => void): Promise<NutritionLabelReading> {
  const canvas = await labelCanvas(photo, signal);
  return withLabelWorker(signal, async (worker, interrupted) => {
    const readText = async (image: HTMLCanvasElement, mode: PSM) => {
      await Promise.race([worker.setParameters({ tessedit_pageseg_mode: mode, tessedit_char_whitelist: '' }), interrupted]);
      const { data } = await Promise.race([worker.recognize(image, {}, { text: true, blocks: mode === PSM.SPARSE_TEXT }), interrupted]);
      return data;
    };
    let bestText: NutritionLabelReading | undefined;
    function recordText(reading: NutritionLabelReading | undefined) {
      if (!reading || !detectedNutrients(reading)) return;
      if (!bestText || textFields(reading) > textFields(bestText)) {
        bestText = reading;
        onPartial?.(reading);
      }
      return textFields(reading) === (reading.columns?.length ?? 1) * 5 ? reading : undefined;
    }
    async function readPanels(blocks: Block[]) {
      for (const { text, box } of textPanels(canvas, blocks)) {
        const fromLines = recordText(readTextNutritionLabel(text));
        if (fromLines) return fromLines;
        const zoom = Math.min(2, 1900 / (box.right - box.left));
        const crop = cropLabel(canvas, box, zoom, zoom);
        const focused = await readText(normalizeLabelLighting(crop), PSM.SINGLE_BLOCK);
        const completed = recordText(readTextNutritionLabel(focused.text));
        if (completed) return completed;
      }
      return undefined;
    }
    // Wide photos can show several copies of an identical label or several panels with one shared basis.
    const widePhoto = canvas.width >= canvas.height * 1.45;
    const wideNormalized = widePhoto ? normalizeLabelLighting(canvas) : undefined;
    if (wideNormalized) {
      const { text, blocks } = await readText(wideNormalized, PSM.SPARSE_TEXT);
      const completed = recordText(readTextNutritionLabel(text)) ?? await readPanels(blocks ?? []);
      if (completed) return completed;
    }
    const originalLayout = findFoodLabelGrid(canvas) ?? findFoodLabelGrid(canvas, true);
    const readGrid = async (image: HTMLCanvasElement, layout: ReturnType<typeof findFoodLabelGrid>, baseline?: NutritionLabelReading | null) => {
      if (!layout) return null;
      return Promise.race([readRuledFoodLabel(image, layout, worker, signal, baseline), interrupted]);
    };
    const grid = await readGrid(canvas, originalLayout);
    if (grid?.columns?.every(({ values }) => values.cantidad_base && LABEL_NUTRIENTS.every(([key]) => values[key] !== undefined))) return grid;
    if (grid && detectedNutrients(grid)) onPartial?.(grid);
    const normalized = wideNormalized ?? normalizeLabelLighting(canvas);
    const alternateLayout = findFoodLabelGrid(normalized) ?? (!originalLayout ? findFoodLabelGrid(normalized, true) : null);
    const physicalColumns = Boolean(originalLayout || alternateLayout);
    const retry = await readGrid(normalized, alternateLayout ?? originalLayout, grid);
    if (grid?.columns && retry?.columns) {
      // The printed bases establish identity even when one pass misses the portion size.
      for (const column of grid.columns) {
        const other = retry.columns.find(candidate => columnBasis(candidate.label) === columnBasis(column.label));
        if (!other) continue;
        if (column.values.cantidad_base && other.values.cantidad_base &&
          (column.values.cantidad_base !== other.values.cantidad_base || column.values.unidad !== other.values.unidad)) continue;
        if (!column.values.cantidad_base && other.values.cantidad_base) {
          column.label = other.label;
          Object.assign(column.values, { cantidad_base: other.values.cantidad_base, unidad: other.values.unidad, cucharasPorcion: other.values.cucharasPorcion });
          delete column.suggestedAmount;
          delete column.servingDetail;
        }
        for (const [key] of LABEL_NUTRIENTS) {
          const extra = other.values[key];
          if (extra === undefined) continue;
          if (column.values[key] === undefined || column.values[key] === extra) column.values[key] = extra;
          else delete column.values[key];
        }
      }
      return grid;
    }
    if (grid && detectedNutrients(grid) > 0) return grid;
    if (retry && detectedNutrients(retry) > 0) return retry;

    const data = await readText(canvas, PSM.SINGLE_BLOCK);
    const primary = readNutritionLabel(data.text);
    const textPrimary = readTextNutritionLabel(data.text);
    const completed = recordText(textPrimary);
    if (completed) return completed;
    if (!textPrimary && (!physicalColumns || primary.columns) && detectedNutrients(primary) >= 3) return primary;

    // Las líneas y columnas impresas pueden quedar como bloques separados.
    const extra = await readText(canvas, PSM.SPARSE_TEXT);
    const rows = rowsFromBlocks(extra.blocks ?? []);
    const fallback = readNutritionLabel(rows);
    recordText(readTextNutritionLabel(extra.text));
    recordText(readTextNutritionLabel(rows));
    if (!wideNormalized) {
      const { text, blocks } = await readText(normalized, PSM.SPARSE_TEXT);
      const full = recordText(readTextNutritionLabel(text)) ?? await readPanels(blocks ?? []);
      if (full) return full;
    }
    if (bestText) return bestText;
    if (physicalColumns && !primary.columns && !fallback.columns) return { values: {}, multipleColumns: true };
    if (fallback.multipleColumns !== primary.multipleColumns) return fallback.multipleColumns ? fallback : primary;
    return detectedNutrients(fallback) > detectedNutrients(primary) ? fallback : primary;
  });
}
