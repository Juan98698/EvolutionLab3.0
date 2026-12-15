import { labelCanvas } from './foodLabelCanvas';
import { cropLabel } from './foodLabelCellImage';
import { findFoodLabelGrid } from './foodLabelGridGeometry';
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

function secondLabelView(canvas: HTMLCanvasElement) {
  const adjusted = normalizeLabelLighting(canvas);
  const grid = findFoodLabelGrid(adjusted);
  if (!grid?.servingBox || grid.rows.length < 3) return adjusted;
  const boxes = [grid.servingBox, grid.caption, ...grid.header, ...grid.energy,
    ...grid.rows.flatMap(row => [row.label, ...row.values])];
  const left = Math.min(...boxes.map(box => box.left)) / grid.scale;
  const right = Math.max(...boxes.map(box => box.right)) / grid.scale;
  const top = Math.min(...boxes.map(box => box.top)) / grid.scale;
  const bottom = Math.max(...boxes.map(box => box.bottom)) / grid.scale;
  const horizontalMargin = (right - left) * .15;
  const verticalMargin = (bottom - top) * .20;
  return cropLabel(adjusted, {
    left: Math.max(0, left - horizontalMargin), right: Math.min(canvas.width, right + horizontalMargin),
    top: Math.max(0, top - verticalMargin), bottom: Math.min(canvas.height, bottom + verticalMargin),
  }, 1, 1);
}

async function requestReading(photo: File, signal: AbortSignal): Promise<AiFoodLabelResult | undefined> {
  const { data: { session } } = await supabase.auth.getSession();
  signal.throwIfAborted();
  if (!session?.access_token) return undefined;
  const canvas = await labelCanvas(photo, signal);
  const response = await fetch('/api/food-label', {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ image: jpegData(canvas), secondView: jpegData(secondLabelView(canvas)) }),
    signal,
  });
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) return undefined;
  return response.json();
}

export async function readFoodLabelWithAi(photo: File, signal: AbortSignal): Promise<AiFoodLabelResult | undefined> {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(36_000)]);
  deadline.throwIfAborted();
  let onAbort = () => {};
  const interrupted = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(deadline.reason);
    deadline.addEventListener('abort', onAbort, { once: true });
  });
  try {
    return await Promise.race([requestReading(photo, deadline), interrupted]);
  } finally {
    deadline.removeEventListener('abort', onAbort);
  }
}
