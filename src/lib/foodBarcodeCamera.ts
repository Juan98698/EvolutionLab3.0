import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { normalizeFoodBarcode } from './foodBarcode';

export async function scanFoodBarcode(video: HTMLVideoElement, signal: AbortSignal, onRead: (code: string) => void): Promise<void> {
  const hints = new Map([[DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.ITF]]]);
  const reader = new BrowserMultiFormatReader(hints);
  let controls: IScannerControls | undefined;
  const stop = () => {
    const scanner = controls;
    controls = undefined;
    if (scanner) {
      // Algunos controles del navegador terminan de liberar la cámara de forma asíncrona.
      void Promise.resolve().then(() => scanner.stop()).catch(() => {});
    }
  };
  if (signal.aborted) return;
  signal.addEventListener('abort', stop, { once: true });
  let found = false;
  try {
    controls = await reader.decodeFromVideoElement(video, result => {
      const code = result?.getText();
      if (signal.aborted || found || !code || !normalizeFoodBarcode(code)) return;
      found = true;
      onRead(code);
    });
    if (signal.aborted) stop();
  } catch (error) {
    stop();
    if (!signal.aborted) throw error;
  }
}
