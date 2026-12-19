import type { NutritionLabelReading } from '../../lib/nutritionLabel';
import { requestFoodLabelWithAi, useFoodLabelPhoto } from './useFoodLabelPhoto';

interface PersonalFoodLabelOptions {
  enabled: boolean;
  onStart: () => void;
  onReading: (reading: NutritionLabelReading) => void;
  onError: (message: string) => void;
}

export function usePersonalFoodLabel({ enabled, onStart, onReading, onError }: PersonalFoodLabelOptions) {
  const { reading, readPhoto } = useFoodLabelPhoto(enabled);

  function readLabel(photo: File) {
    if (!navigator.onLine) {
      onError('Conéctate a internet para leer la tabla con Gemini.');
      return;
    }
    void readPhoto(photo, async (file, signal) => {
      onStart();
      try {
        const result = await requestFoodLabelWithAi(file, signal, 'personal');
        if (signal.aborted) return;
        if (!result) {
          onError('Gemini no está disponible para esta foto. Encuadra solo la tabla nutricional y vuelve a intentar, o ingresa sus datos.');
        } else if (!result.reading) {
          onError('Gemini no pudo leer la tabla. Puedes ingresar los datos legibles de la etiqueta.');
        } else {
          onReading(result.reading);
        }
      } catch {
        if (!signal.aborted) onError('No se pudo procesar la imagen con Gemini. Puedes ingresar los datos de la etiqueta.');
      }
    });
  }

  return { reading, readLabel };
}
