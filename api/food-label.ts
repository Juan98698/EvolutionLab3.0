import type { VercelRequest, VercelResponse } from './_lib/types';
import { isAuthError, verifyAuth } from './_lib/verifyAuth.js';
import { DEFAULT_FOOD_LABEL_MODEL, isFreeFoodLabelModel, readGeminiFoodLabel, readGeminiPersonalFoodLabel } from './_lib/geminiFoodLabel.js';

const maxImageLength = 1_750_000;
const photoRequests = new Map<string, number[]>();

function isJpeg(value: unknown): value is string {
  return typeof value === 'string' && value.length <= maxImageLength && value.length % 4 === 0 &&
    /^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(value);
}

function allowPhoto(userId: string) {
  const now = Date.now();
  for (const [id, times] of photoRequests) if (times.at(-1)! <= now - 60_000) photoRequests.delete(id);
  const recent = (photoRequests.get(userId) ?? []).filter(time => time > now - 60_000);
  if (recent.length >= 10 || (recent.length === 0 && photoRequests.size >= 1000)) return false;
  photoRequests.set(userId, [...recent, now]);
  return true;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Utiliza POST.' });
  }
  const key = process.env.GEMINI_API_KEY?.trim();
  const model = process.env.GEMINI_NUTRITION_MODEL?.trim() || DEFAULT_FOOD_LABEL_MODEL;
  if (!key || !isFreeFoodLabelModel(model)) return res.status(503).json({ error: 'La lectura en línea no está disponible.' });
  try {
    const auth = await verifyAuth(req);
    if (isAuthError(auth)) return res.status(auth.status).json({ error: auth.error });
    const { image, secondView, purpose } = req.body ?? {};
    if (!isJpeg(image) || !isJpeg(secondView)) return res.status(400).json({ error: 'La foto debe estar en formato JPEG.' });
    if (!allowPhoto(auth.user.id)) return res.status(429).json({ error: 'Se alcanzó el límite temporal de fotos.' });
    if (purpose === 'personal') {
      const reading = await readGeminiPersonalFoodLabel(key, image, secondView);
      return res.status(200).json({ reading, autoAccept: false });
    }
    const reading = await readGeminiFoodLabel(key, model, image, secondView);
    if (reading === undefined) return res.status(422).json({ error: 'La etiqueta requiere el lector de producto preparado o cuchara medidora.' });
    return res.status(200).json({ reading, autoAccept: Boolean(reading) && process.env.GEMINI_NUTRITION_AUTO_ACCEPT === 'true' });
  } catch {
    return res.status(503).json({ error: 'No se pudo completar la lectura en línea.' });
  }
}
