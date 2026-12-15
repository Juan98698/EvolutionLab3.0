function drawLabel(source: CanvasImageSource, width: number, height: number, signal: AbortSignal): HTMLCanvasElement {
  signal.throwIfAborted();
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 2300 / Math.max(width, height));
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

export async function labelCanvas(photo: File, signal: AbortSignal): Promise<HTMLCanvasElement> {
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
