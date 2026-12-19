import type { VercelRequest, VercelResponse } from './_lib/types';
import { isAuthError, verifyAuth } from './_lib/verifyAuth.js';
import { foodLabelQuota } from './_lib/foodLabelQuota.js';
import { readGeminiFoodLabel, readGeminiPersonalFoodLabel } from './_lib/geminiFoodLabel.js';

const maxImageLength = 1_750_000;

function isJpeg(value: unknown): value is string {
  return typeof value === 'string' && value.length <= maxImageLength && value.length % 4 === 0 &&
    /^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(value);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Utiliza POST.' });
  }
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) return res.status(503).json({ error: 'La lectura en línea no está disponible.' });
  try {
    const auth = await verifyAuth(req);
    if (isAuthError(auth)) return res.status(auth.status).json({ error: auth.error });
    const { image, secondView, purpose } = req.body ?? {};
    if (!isJpeg(image) || !isJpeg(secondView)) return res.status(400).json({ error: 'La foto debe estar en formato JPEG.' });
    const reserve = foodLabelQuota(auth.user.id);
    const primary = await reserve('flash');
    if (primary !== 'allowed') {
      return res.status(429).json({ error: primary === 'account_limit'
        ? 'Alcanzaste el límite de lectura en línea de tu cuenta.'
        : 'Se alcanzó el presupuesto diario de lectura en línea.' });
    }
    res.setHeader('X-Food-Label-Hydrogen', 'not-attempted');
    const reserveConfirmation = async () => {
      if (await reserve('hydrogen') !== 'allowed') return false;
      res.setHeader('X-Food-Label-Hydrogen', 'attempted');
      return true;
    };
    if (purpose === 'personal') {
      const reading = await readGeminiPersonalFoodLabel(key, image, secondView, reserveConfirmation);
      return res.status(200).json({ reading, autoAccept: false });
    }
    const result = await readGeminiFoodLabel(key, image, secondView, reserveConfirmation);
    if (!result) return res.status(422).json({ error: 'La etiqueta requiere el lector de producto preparado o cuchara medidora.' });
    return res.status(200).json({
      reading: result.reading,
      autoAccept: result.verified && process.env.GEMINI_NUTRITION_AUTO_ACCEPT === 'true',
    });
  } catch {
    return res.status(503).json({ error: 'No se pudo completar la lectura en línea.' });
  }
}
