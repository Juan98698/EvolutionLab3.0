import { labelCanvas } from './foodLabelCanvas';
import { cropLabel } from './foodLabelCellImage';
import { findFoodLabelGrid, type LabelBox } from './foodLabelGridGeometry';
import { normalizeLabelLighting } from './foodLabelLighting';
import { supabase } from './supabaseClient';
import type { NutritionLabelReading } from './nutritionLabel';

export interface AiFoodLabelResult {
  reading: NutritionLabelReading | null;
  autoAccept: boolean;
}

function jpegData(canvas: HTMLCanvasElement) {
  for (const quality of [.92, .8, .65]) {
    const data = canvas.toDataURL('image/jpeg', quality);
    if (data.startsWith('data:image/jpeg;base64,') && data.length <= 1_750_000) return data.slice(23);
  }
  throw new Error('No se pudo preparar la foto para la lectura en línea.');
}

function gridLabelBounds(canvas: HTMLCanvasElement): LabelBox | undefined {
  const grid = findFoodLabelGrid(canvas);
  if (!grid?.servingBox || grid.rows.length < 3) return undefined;
  const boxes = [grid.servingBox, grid.caption, ...grid.header, ...grid.energy,
    ...grid.rows.map(row => row.label), ...grid.valueRows.flat()];
  return {
    left: Math.floor(Math.min(...boxes.map(box => box.left)) / grid.scale),
    right: Math.min(canvas.width, Math.ceil((Math.max(...boxes.map(box => box.right)) + 1) / grid.scale)),
    top: Math.floor(Math.min(...boxes.map(box => box.top)) / grid.scale),
    bottom: Math.min(canvas.height, Math.ceil((Math.max(...boxes.map(box => box.bottom)) + 1) / grid.scale)),
  };
}

async function requestReading(photo: File, signal: AbortSignal, purpose?: 'personal'): Promise<AiFoodLabelResult | undefined> {
  const { data: { session } } = await supabase.auth.getSession();
  signal.throwIfAborted();
  if (!session?.access_token) return undefined;
  const canvas = await labelCanvas(photo, signal);
  const bounds = gridLabelBounds(canvas) ?? await import('./foodLabelOcr').then(({ locateFoodLabelText }) => locateFoodLabelText(canvas, signal));
  signal.throwIfAborted();
  if (!bounds || (bounds.left === 0 && bounds.top === 0 && bounds.right === canvas.width && bounds.bottom === canvas.height)) return undefined;
  const cropped = cropLabel(canvas, bounds, 1, 1);
  const response = await fetch('/api/food-label', {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ image: jpegData(cropped), secondView: jpegData(normalizeLabelLighting(cropped)), purpose }),
    signal,
  });
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) return undefined;
  return response.json();
}

export async function readFoodLabelWithAi(photo: File, signal: AbortSignal, purpose?: 'personal'): Promise<AiFoodLabelResult | undefined> {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(36_000)]);
  deadline.throwIfAborted();
  let onAbort = () => {};
  const interrupted = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(deadline.reason);
    deadline.addEventListener('abort', onAbort, { once: true });
  });
  try {
    return await Promise.race([requestReading(photo, deadline, purpose), interrupted]);
  } finally {
    deadline.removeEventListener('abort', onAbort);
  }
}
