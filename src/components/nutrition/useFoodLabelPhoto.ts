import { useCallback, useEffect, useRef, useState } from 'react';

export const aiLabelEnabled = import.meta.env.VITE_NUTRITION_LABEL_AI === 'true';

export async function requestFoodLabelWithAi(photo: File, signal: AbortSignal, purpose?: 'personal') {
  const { readFoodLabelWithAi } = await import('../../lib/foodLabelAi');
  if (signal.aborted) return;
  return purpose ? readFoodLabelWithAi(photo, signal, purpose) : readFoodLabelWithAi(photo, signal);
}

export function useFoodLabelPhoto(enabled = true) {
  const [reading, setReading] = useState(false);
  const request = useRef<AbortController | null>(null);

  const cancelReading = useCallback(() => {
    request.current?.abort();
    request.current = null;
    setReading(false);
  }, []);

  useEffect(() => {
    if (!enabled) cancelReading();
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [enabled, cancelReading]);

  async function readPhoto(photo: File, read: (photo: File, signal: AbortSignal) => Promise<void>) {
    if (!enabled) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setReading(true);
    try {
      await read(photo, controller.signal);
    } finally {
      if (request.current === controller) {
        request.current = null;
        setReading(false);
      }
    }
  }

  return { reading, readPhoto, cancelReading };
}
