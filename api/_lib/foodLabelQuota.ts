import { createClient } from '@supabase/supabase-js';

type BudgetResult = 'allowed' | 'account_limit' | 'model_limit';

function readLimit(name: string, defaultValue: number, minimum: number) {
  const value = process.env[name]?.trim();
  if (!value) return defaultValue;
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < minimum || limit > 2_147_483_647) {
    throw new Error(`Límite inválido para ${name}.`);
  }
  return limit;
}

export function foodLabelQuota(accountId: string) {
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('La cuota del lector no está disponible.');

  const accountLimit = readLimit('GEMINI_NUTRITION_ACCOUNT_DAILY_LIMIT', 30, 1);
  const flashLimit = readLimit('GEMINI_NUTRITION_FLASH_DAILY_BUDGET', 400, 0);
  const hydrogenLimit = readLimit('GEMINI_NUTRITION_HYDROGEN_DAILY_BUDGET', 15, 0);
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  return async (model: 'flash' | 'hydrogen'): Promise<BudgetResult> => {
    const { data, error } = await client.rpc('reserve_food_label_request', {
      p_account_id: accountId,
      p_model: model,
      p_model_daily_limit: model === 'flash' ? flashLimit : hydrogenLimit,
      p_account_daily_limit: accountLimit,
    });
    if (error || (data !== 'allowed' && data !== 'account_limit' && data !== 'model_limit')) {
      throw new Error('No se pudo reservar la cuota del lector.');
    }
    return data;
  };
}
