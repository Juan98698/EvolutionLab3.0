export interface LabelBox { left: number; top: number; right: number; bottom: number }
export interface LabelCell extends LabelBox {
  width: number;
  height: number;
  topEdge: Int16Array;
  bottomEdge: Int16Array;
}
type Pair = [LabelCell, LabelCell];

export function luminance(data: Uint8ClampedArray, index: number): number {
  return data[index] * .21 + data[index + 1] * .72 + data[index + 2] * .07;
}

function createCell(left: number, right: number, topEdge: Int16Array, bottomEdge: Int16Array): LabelCell {
  const top = Math.min(...topEdge), bottom = Math.max(...bottomEdge);
  return { left, right, top, bottom, width: right - left + 1, height: bottom - top + 1, topEdge, bottomEdge };
}

function sampleImage(source: HTMLCanvasElement) {
  const sample = document.createElement('canvas');
  const scale = Math.min(1, 960 / Math.max(source.width, source.height));
  sample.width = Math.max(1, Math.round(source.width * scale));
  sample.height = Math.max(1, Math.round(source.height * scale));
  const { width, height } = sample;
  const context = sample.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(source, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  const gray = new Uint8Array(width * height);
  for (let i = 0; i < gray.length; i++) gray[i] = luminance(data, i * 4);
  return { scale, gray, width, height };
}

function sampleCells(image: ReturnType<typeof sampleImage>, threshold: number, compact: boolean) {
  const { width, height, gray } = image;
  const light = Uint8Array.from(gray, pixel => +(pixel >= threshold));
  const cells: LabelCell[] = [];
  const queue = new Int32Array(light.length);
  let length = 0;
  function visit(index: number) {
    if (!light[index]) return;
    light[index] = 0;
    queue[length++] = index;
  }
  for (let i = 0; i < light.length; i++) {
    if (!light[i]) continue;
    length = 0;
    visit(i);
    let left = width, top = height, right = 0, bottom = 0;
    for (let j = 0; j < length; j++) {
      const index = queue[j], x = index % width, y = Math.floor(index / width);
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
      if (x > 0) visit(index - 1);
      if (x < width - 1) visit(index + 1);
      visit(index - width);
      visit(index + width);
    }
    const w = right - left + 1, h = bottom - top + 1;
    if (w < (compact ? .055 : .10) * width || h < (compact ? .006 : .012) * height || length < .49 * w * h) continue;
    const topEdge = new Int16Array(w).fill(height);
    const bottomEdge = new Int16Array(w);
    for (let j = 0; j < length; j++) {
      const index = queue[j], x = index % width - left, y = Math.floor(index / width);
      topEdge[x] = Math.min(topEdge[x], y);
      bottomEdge[x] = Math.max(bottomEdge[x], y);
    }
    cells.push({ left, right, top, bottom, width: w, height: h, topEdge, bottomEdge });
  }
  return { ...image, cells };
}

export function edgeHeight(cell: LabelCell, fraction: number) {
  const middle = Math.round((cell.width - 1) * fraction);
  const radius = Math.max(1, Math.round(cell.width * .025));
  const tracks = (edge: Int16Array) => {
    const values = [...edge.slice(Math.max(0, middle - radius), middle + radius + 1)].sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)];
  };
  return { top: tracks(cell.topEdge), bottom: tracks(cell.bottomEdge) };
}

function sameRow(left: LabelCell, right: LabelCell) {
  const a = edgeHeight(left, .91), b = edgeHeight(right, .09);
  const height = Math.min(a.bottom - a.top, b.bottom - b.top);
  return height > 0 && Math.max(a.bottom - a.top, b.bottom - b.top) < 1.65 * height &&
    Math.abs(a.top + a.bottom - b.top - b.bottom) <= .78 * height;
}

function aligned(a: LabelCell, b: LabelCell) {
  return Math.abs(a.left - b.left) < .15 * b.width && Math.abs(a.right - b.right) < .15 * b.width;
}

function findRows(cells: LabelCell[]) {
  if (cells.length < 8 || cells.length > 85) return [];
  const pairs: Pair[] = [];
  for (const a of cells) {
    for (const b of cells) {
      const gap = b.left - a.right;
      if (gap > 0 && gap <= .24 * a.width && b.width >= .56 * a.width && b.width <= 1.7 * a.width && sameRow(a, b)) pairs.push([a, b]);
    }
  }
  const groups = pairs.map(pair => pairs.filter(other => pair.every((cell, i) => aligned(cell, other[i]))));
  return groups.sort((a, b) => b.length - a.length);
}

function findHeader(cells: LabelCell[], groups: Pair[][],
  recoverCaption?: (header: Pair, energy: Pair, body: Pair[]) => LabelCell | null) {
  for (const group of groups) {
    if (group.length < 4) return;
    const rows = [...group].sort((a, b) => a[0].top - b[0].top);
    for (let i = 0; i < Math.min(3, rows.length - 3); i++) {
      const header = rows[i], energy = rows[i + 1];
      const upper = edgeHeight(header[0], .09), lower = edgeHeight(energy[0], .09);
      if (lower.top - upper.bottom > header[0].height * .3 || lower.top <= upper.top) continue;
      const body = rows.slice(i + 2);
      const caption = cells.find(cell => {
        const seam = edgeHeight(cell, .91);
        return cell.width >= .7 * header[0].width && cell.right < header[0].left && header[0].left - cell.right < .16 * header[0].width &&
          Math.abs(seam.top - upper.top) <= .45 * header[0].height && Math.abs(seam.bottom - lower.bottom) <= .45 * energy[0].height;
      }) ?? recoverCaption?.(header, energy, body);
      if (caption) return { caption, header, energy, body };
    }
  }
  return undefined;
}

function recoverOpenCaption(raster: ReturnType<typeof sampleCells>, labelCells: LabelCell[], header: Pair, energy: Pair, body: Pair[]) {
  // A broken border can join the caption to the surrounding packaging. The
  // remaining row labels still establish its left edge and numeric columns.
  const edges = body.flatMap(([value]) => labelCells.filter(cell => cell.right < value.left &&
    value.left - cell.right < value.width * .16 && cell.width >= value.width * .7 && cell.width < value.width * 3 &&
    sameRow(cell, value)).map(cell => cell.left)).sort((a, b) => a - b);
  if (edges.length < 3) return null;
  const left = Math.max(1, edges[Math.floor(edges.length / 2)]), right = header[0].left - 3;
  if (right <= left) return null;
  const upper = edgeHeight(header[0], .08), lower = edgeHeight(energy[0], .08);
  const height = lower.bottom - upper.top;
  const top = followEdge(raster, upper.top - 1, left, right, height / 2);
  const bottom = followEdge(raster, lower.bottom + 1, left, right, height / 2);
  if (!top || !bottom || top.some((y, i) => bottom[i] - y < height * .7)) return null;
  return createCell(left, right, top, bottom);
}

// Thin horizontal lines may disappear from the connected areas in a phone photo.
// Follow the two dividers from the adjoining numeric cell to keep the label on its own row.
function followEdge(raster: ReturnType<typeof sampleCells>, start: number, left: number, right: number, rowHeight: number) {
  const { gray, width, height } = raster;
  const edge = new Int16Array(right - left + 1);
  let last = start, darkColumns = 0;
  for (let x = right; x >= left; x--) {
    let bestY = last, bestScore = -Infinity, darkness = 0;
    for (let dy = -2; dy <= 2; dy++) {
      const y = last + dy;
      if (y < 1 || y >= height - 1 || Math.abs(y - start) > rowHeight) continue;
      const raw = 255 - (gray[y * width + x - 1] + gray[y * width + x] + gray[y * width + x + 1]) / 3;
      const score = raw - 24 * Math.abs(dy);
      if (score > bestScore) { bestScore = score; bestY = y; darkness = raw; }
    }
    if (darkness >= 95) { last = bestY; darkColumns++; }
    edge[x - left] = last;
  }
  return darkColumns >= edge.length * .40 ? edge : null;
}

function rowLabel(raster: ReturnType<typeof sampleCells>, caption: LabelCell, value: LabelCell): LabelCell | null {
  const measured = edgeHeight(value, .07);
  const near = raster.cells.find(cell => Math.abs(cell.left - caption.left) < caption.width * .14 &&
    cell.right < value.left && value.left - cell.right < value.width * .13 && sameRow(cell, value) &&
    Math.abs(edgeHeight(cell, .91).bottom - measured.bottom) < value.height * .35 && cell.height < value.height * 1.7);
  if (near) return near;
  const left = Math.max(1, caption.left - 2), right = value.left - 4;
  const rowHeight = measured.bottom - measured.top;
  if (right <= left || rowHeight <= 0) return null;
  const top = followEdge(raster, measured.top - 1, left, right, rowHeight);
  const bottom = followEdge(raster, measured.bottom + 1, left, right, rowHeight);
  if (!top || !bottom || top.some((y, i) => bottom[i] - y < rowHeight * .48)) return null;
  return createCell(left, right, top, bottom);
}

export function findFoodLabelGrid(source: HTMLCanvasElement, compact = false) {
  const image = sampleImage(source);
  // The higher threshold can recover fine rules washed out by lighting or resizing.
  const rasters = [135, 155].map(threshold => sampleCells(image, threshold, compact));
  const labelCells = compact ? rasters.flatMap(raster => raster.cells) : [];
  const candidates = rasters.flatMap(raster => {
    const layout = findHeader(raster.cells, findRows(raster.cells), compact
      ? (header, energy, body) => recoverOpenCaption(raster, labelCells, header, energy, body) : undefined);
    return layout ? [{ raster, layout }] : [];
  });
  const chosen = candidates.sort((a, b) => b.layout.body.length - a.layout.body.length)[0];
  if (!chosen) return null;
  const { raster, layout } = chosen;
  const { caption, header, energy, body } = layout;
  const rows = body.flatMap(values => {
    const label = rowLabel(raster, caption, values[0]);
    return label ? [{ label, values }] : [];
  });
  const beforeHeader = raster.cells.filter(cell => cell.width >= caption.width + header[0].width * .7 &&
    Math.abs(cell.left - caption.left) < caption.width * .12 && Math.abs(cell.bottom - caption.top) < caption.height * .23)
    .sort((a, b) => b.bottom - a.bottom)[0];
  const servingBox = beforeHeader ? {
    left: Math.max(beforeHeader.left, caption.left), right: Math.min(beforeHeader.right, header[1].right),
    top: beforeHeader.top, bottom: Math.min(beforeHeader.bottom, caption.top - 2),
  } : compact && caption.top > caption.height ? {
    left: caption.left, right: header[1].right, top: Math.max(0, caption.top - caption.height * 1.65), bottom: caption.top - 2,
  } : null;
  return { caption, header, energy, rows, valueRows: body, servingBox, compact, scale: raster.scale };
}
