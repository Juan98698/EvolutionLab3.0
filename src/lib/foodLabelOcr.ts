import { createWorker, OEM, PSM } from 'tesseract.js';
import workerPath from 'tesseract.js/dist/worker.min.js?url';
import corePath from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url';
import { FOOD_OCR_LANGUAGE_DIRECTORY } from './foodOcrAssets';
import { columnBasis, LABEL_NUTRIENTS, readNutritionLabel, type NutritionLabelReading } from './nutritionLabel';
import { readRuledFoodLabel } from './foodLabelGridOcr';
import { findFoodLabelGrid } from './foodLabelGridGeometry';
import { normalizeLabelLighting } from './foodLabelLighting';
import type { Block } from 'tesseract.js';

function drawLabel(source: CanvasImageSource, width: number, height: number, signal: AbortSignal): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  signal.throwIfAborted();
  const longest = Math.max(width, height);
  const scale = Math.min(1, 2300 / longest);
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No se pudo preparar la imagen.');
  context.fillStyle = 'white';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function labelCanvas(photo: File, signal: AbortSignal): Promise<HTMLCanvasElement> {
  signal.throwIfAborted();
  const bitmap = typeof createImageBitmap === 'function' ? await createImageBitmap(photo).catch(() => null) : null;
  if (bitmap) {
    try { return drawLabel(bitmap, bitmap.width, bitmap.height, signal); }
    finally { bitmap.close(); }
  }
  const url = URL.createObjectURL(photo);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return drawLabel(image, image.naturalWidth, image.naturalHeight, signal);
  } finally {
    URL.revokeObjectURL(url);
  }
}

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

export async function recognizeFoodLabel(photo: File, signal: AbortSignal, onPartial?: (result: NutritionLabelReading) => void): Promise<NutritionLabelReading> {
  const canvas = await labelCanvas(photo, signal);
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
    const originalLayout = findFoodLabelGrid(canvas) ?? findFoodLabelGrid(canvas, true);
    const readGrid = async (image: HTMLCanvasElement, layout: ReturnType<typeof findFoodLabelGrid>, baseline?: NutritionLabelReading | null) => {
      if (!layout) return null;
      return Promise.race([readRuledFoodLabel(image, layout, worker, signal, baseline), interrupted]);
    };
    const grid = await readGrid(canvas, originalLayout);
    if (grid?.columns?.every(({ values }) => values.cantidad_base && LABEL_NUTRIENTS.every(([key]) => values[key] !== undefined))) return grid;
    if (grid && detectedNutrients(grid)) onPartial?.(grid);
    const normalized = normalizeLabelLighting(canvas);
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

    await Promise.race([worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, tessedit_char_whitelist: '' }), interrupted]);
    const { data } = await Promise.race([worker.recognize(canvas), interrupted]);
    const primary = readNutritionLabel(data.text);
    if ((!physicalColumns || primary.columns) && detectedNutrients(primary) >= 3) return primary;

    // Las líneas y columnas impresas pueden quedar como bloques separados.
    await Promise.race([worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, tessedit_char_whitelist: '' }), interrupted]);
    const extra = await Promise.race([worker.recognize(canvas, {}, { text: true, blocks: true }), interrupted]);
    const fallback = readNutritionLabel(rowsFromBlocks(extra.data.blocks ?? []));
    if (physicalColumns && !primary.columns && !fallback.columns) return { values: {}, multipleColumns: true };
    if (fallback.multipleColumns !== primary.multipleColumns) return fallback.multipleColumns ? fallback : primary;
    return detectedNutrients(fallback) > detectedNutrients(primary) ? fallback : primary;
  } finally {
    signal.removeEventListener('abort', stop);
    void creatingWorker.then(worker => worker.terminate()).catch(() => undefined);
  }
}
