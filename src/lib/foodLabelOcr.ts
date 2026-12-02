import { createWorker, OEM, PSM } from 'tesseract.js';
import workerPath from 'tesseract.js/dist/worker.min.js?url';
import corePath from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url';
import { FOOD_OCR_LANGUAGE_DIRECTORY } from './foodOcrAssets';

export async function recognizeFoodLabel(photo: File, signal: AbortSignal): Promise<string> {
  const bitmap = await createImageBitmap(photo);
  const canvas = document.createElement('canvas');
  try {
    signal.throwIfAborted();
    const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No se pudo preparar la imagen.');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  } finally {
    bitmap.close();
  }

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
    await Promise.race([worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: '1' }), interrupted]);
    const { data } = await Promise.race([worker.recognize(canvas), interrupted]);
    return data.text;
  } finally {
    signal.removeEventListener('abort', stop);
    void creatingWorker.then(worker => worker.terminate()).catch(() => undefined);
  }
}
