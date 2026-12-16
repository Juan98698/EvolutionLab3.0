import { describe, expect, it, vi } from 'vitest';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { scanFoodBarcode } from '../foodBarcodeCamera';

describe('scanFoodBarcode', () => {
  it('detiene el lector una vez incluso si falla el cierre asíncrono de la cámara', async () => {
    const stop = vi.fn().mockRejectedValue(new DOMException('setPhotoOptions failed', 'UnknownError'));
    const decode = vi.spyOn(BrowserMultiFormatReader.prototype, 'decodeFromVideoElement')
      .mockResolvedValue({ stop });
    const controller = new AbortController();

    try {
      await scanFoodBarcode({} as HTMLVideoElement, controller.signal, vi.fn());
      controller.abort();
      controller.abort();
      await vi.waitFor(() => expect(stop).toHaveBeenCalledTimes(1));
    } finally {
      decode.mockRestore();
    }
  });
});
