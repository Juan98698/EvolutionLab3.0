// Estimate the paper brightness in each tile, then interpolate between tiles.
// This keeps the thin dividers and decimal marks visible across a curved or shadowed label.
export function normalizeLabelLighting(source: HTMLCanvasElement): HTMLCanvasElement {
  const { width, height } = source;
  const output = document.createElement('canvas');
  output.width = width;
  output.height = height;
  const context = output.getContext('2d')!;
  context.drawImage(source, 0, 0);
  const pixels = context.getImageData(0, 0, width, height);
  const data = pixels.data;
  const size = Math.max(20, Math.round(Math.min(width, height) / 16));
  const cols = Math.ceil(width / size), rows = Math.ceil(height / size);
  const paper = new Float32Array(cols * rows);
  const histogram = new Uint32Array(256);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      histogram.fill(0);
      let count = 0;
      for (let y = row * size; y < Math.min(height, (row + 1) * size); y += 2) {
        for (let x = col * size; x < Math.min(width, (col + 1) * size); x += 2) {
          const i = (y * width + x) * 4;
          histogram[Math.round(.299 * data[i] + .587 * data[i + 1] + .114 * data[i + 2])]++;
          count++;
        }
      }
      let level = 0, sum = 0;
      while (level < 255 && (sum += histogram[level]) < count * .85) level++;
      paper[row * cols + col] = Math.max(85, level);
    }
  }
  for (let y = 0; y < height; y++) {
    const gy = Math.max(0, Math.min(rows - 1, (y + .5) / size - .5));
    const a = Math.floor(gy) * cols, b = Math.ceil(gy) * cols, fy = gy % 1;
    for (let x = 0; x < width; x++) {
      const gx = Math.max(0, Math.min(cols - 1, (x + .5) / size - .5));
      const left = Math.floor(gx), right = Math.ceil(gx), fx = gx % 1;
      const top = paper[a + left] * (1 - fx) + paper[a + right] * fx;
      const bottom = paper[b + left] * (1 - fx) + paper[b + right] * fx;
      const background = top * (1 - fy) + bottom * fy;
      const i = (y * width + x) * 4;
      const relative = (.299 * data[i] + .587 * data[i + 1] + .114 * data[i + 2]) / background;
      data[i] = data[i + 1] = data[i + 2] = (relative - .15) * 300;
    }
  }
  context.putImageData(pixels, 0, 0);
  return output;
}

function localExtremum(values: Float32Array, width: number, height: number, radius: number, horizontal: boolean, high: boolean) {
  const result = new Float32Array(values.length);
  const stride = horizontal ? 1 : width;
  const span = horizontal ? width : height;
  const pick = high ? Math.max : Math.min;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      const position = horizontal ? x : y;
      let value = values[index];
      for (let delta = Math.max(-radius, -position); delta <= Math.min(radius, span - position - 1); delta++) {
        value = pick(value, values[index + delta * stride]);
      }
      result[index] = value;
    }
  }
  return result;
}

// Estimate the glare beneath the ink by closing narrow gaps in a single
// colour channel. Subtracting that local background preserves faint strokes.
export function emphasizeLabelInk(source: HTMLCanvasElement, channel: 1 | 2 | 'redInk', radius: number, cutoff = 0) {
  const { width, height } = source;
  const image = source.getContext('2d')!.getImageData(0, 0, width, height);
  const gray = Float32Array.from({ length: width * height }, (_, i) => channel === 'redInk'
    ? 255 * image.data[i * 4 + 1] / Math.max(1, image.data[i * 4]) : image.data[i * 4 + channel]);
  const across = localExtremum(gray, width, height, radius, true, true);
  const light = localExtremum(across, width, height, radius, false, true);
  const floor = localExtremum(light, width, height, radius, true, false);
  const paper = localExtremum(floor, width, height, radius, false, false);
  for (let i = 0; i < gray.length; i++) {
    const stroke = paper[i] - gray[i];
    const shade = cutoff ? Number(stroke <= cutoff) * 255 : 255 - stroke * 7.5;
    image.data.fill(Math.max(0, Math.min(255, shade)), i * 4, i * 4 + 3);
  }
  const output = document.createElement('canvas');
  output.width = width;
  output.height = height;
  output.getContext('2d')!.putImageData(image, 0, 0);
  return output;
}
