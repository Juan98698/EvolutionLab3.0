import { edgeHeight, luminance, type LabelBox, type LabelCell } from './foodLabelGridGeometry';

export function cropLabel(source: HTMLCanvasElement, box: LabelBox, zoomX: number, zoomY: number) {
  const width = box.right - box.left, height = box.bottom - box.top;
  const image = document.createElement('canvas');
  image.width = Math.round(width * zoomX) + 24;
  image.height = Math.round(height * zoomY) + 24;
  const context = image.getContext('2d', { willReadFrequently: true })!;
  context.fillStyle = 'white';
  context.fillRect(0, 0, image.width, image.height);
  context.drawImage(source, box.left, box.top, width, height, 12, 12, width * zoomX, height * zoomY);
  return image;
}

export function cellImage(source: HTMLCanvasElement, box: LabelBox | LabelCell, scale: number, targetHeight: number, targetWidth: number) {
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

export function inkBands(data: Uint8ClampedArray, width: number, box: LabelBox, threshold: number) {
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

// Narrow print and cylindrical packaging can squeeze letters until "g" resembles "9".
export function widen(image: HTMLCanvasElement, factor: number) {
  const retry = document.createElement('canvas');
  retry.width = Math.round(image.width * factor);
  retry.height = image.height;
  retry.getContext('2d')!.drawImage(image, 0, 0, retry.width, retry.height);
  return retry;
}

// Read a numeric cell a second way, directly from the photograph. A single affine
// transform follows the slope of the row without breaking a digit that touches a rule.
export function deskewNumber(source: HTMLCanvasElement, cell: LabelCell, scale: number) {
  const left = edgeHeight(cell, .15), right = edgeHeight(cell, .85);
  const slope = (right.top + right.bottom - left.top - left.bottom) / (1.4 * cell.width);
  const h = (left.bottom - left.top + right.bottom - right.top) / 2;
  const y = (left.top + right.top) / 2 - slope * cell.width / 2;
  const factor = Math.min(68 / Math.max(h, 1), 440 / cell.width);
  const canvas = document.createElement('canvas');
  const w = cell.width * .92, height = Math.max(1, h - 1.5);
  canvas.width = Math.ceil(w * factor) + 24;
  canvas.height = Math.ceil(height * factor) + 24;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.beginPath();
  ctx.rect(12, 12, w * factor, height * factor);
  ctx.clip();
  ctx.setTransform(scale * factor, -slope * scale * factor, 0, scale * factor,
    12 - (cell.left + cell.width * .04) * factor, 12 - (y + .75 - slope * cell.left) * factor);
  ctx.drawImage(source, 0, 0);
  return canvas;
}

export function isolateRowName(image: HTMLCanvasElement, narrow: boolean) {
  const { width, height } = image;
  const top = Math.round(height * (narrow ? .24 : .23));
  const bottom = Math.round(height * (narrow ? .78 : .82));
  const data = image.getContext('2d')!.getImageData(0, 0, width, height).data;
  const bands = inkBands(data, width, { left: 13, right: width - 13, top, bottom }, narrow ? 165 : 175);
  if (!bands.length) return null;
  const left = Math.max(12, bands[0].left - 4), right = Math.min(width - 12, bands.at(-1)!.right + 5);
  return cropLabel(image, { left, right, top, bottom }, narrow ? 1.5 : 1.1, narrow ? 1 : .74);
}
