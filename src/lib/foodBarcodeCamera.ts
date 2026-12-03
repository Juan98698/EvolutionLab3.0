import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { normalizeFoodBarcode } from './foodBarcode';

export async function scanFoodBarcode(video: HTMLVideoElement, signal: AbortSignal, onRead: (code: string) => void): Promise<void> {
  const hints = new Map([[DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.ITF]]]);
  const reader = new BrowserMultiFormatReader(hints);
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
  let controls: IScannerControls | undefined;
  const stop = () => {
    controls?.stop();
    stream.getTracks().forEach(track => track.stop());
  };
  if (signal.aborted) { stop(); return; }
  signal.addEventListener('abort', stop, { once: true });
  let found = false;
  try {
    controls = await reader.decodeFromStream(stream, video, result => {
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
