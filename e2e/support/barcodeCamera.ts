import type { Page } from '@playwright/test';

function barcodeBars(code: string) {
  const left = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
  const parity = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
  const invert = (bits: string) => bits.replace(/[01]/g, bit => bit === '0' ? '1' : '0');
  const leading = [...code.slice(1, 7)].map((digit, i) => parity[Number(code[0])][i] === 'L'
    ? left[Number(digit)] : [...invert(left[Number(digit)])].reverse().join('')).join('');
  const trailing = [...code.slice(7)].map(digit => invert(left[Number(digit)])).join('');
  return '101' + leading + '01010' + trailing + '101';
}

export async function mockBarcodeCamera(page: Page, code: string, rejectPreferredResolution = false) {
  await page.addInitScript(({ bars, rejectPreferredResolution }) => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: async ({ video }: MediaStreamConstraints) => {
      if (rejectPreferredResolution && typeof video === 'object' && video.width) {
        throw new DOMException('setPhotoOptions failed', 'UnknownError');
      }
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 360;
      const context = canvas.getContext('2d')!;
      const stream = canvas.captureStream(10);
      const track = stream.getVideoTracks()[0];
      const frame = window.setInterval(() => {
        if (track.readyState === 'ended') { window.clearInterval(frame); return; }
        context.fillStyle = 'white';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.fillStyle = 'black';
        [...bars].forEach((bit, i) => { if (bit === '1') context.fillRect(130 + 4 * i, 100, 4, 150); });
      }, 100);
      return stream;
    } });
  }, { bars: barcodeBars(code), rejectPreferredResolution });
}
