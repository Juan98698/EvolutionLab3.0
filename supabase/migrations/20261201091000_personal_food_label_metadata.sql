BEGIN;

ALTER TABLE public.alimentos_personalizados
  ADD COLUMN IF NOT EXISTS marca text,
  ADD COLUMN IF NOT EXISTS codigo_barras text CHECK (public.valid_food_gtin(codigo_barras)),
  ADD COLUMN IF NOT EXISTS cantidad_porcion numeric CHECK (
    cantidad_porcion IS NULL OR (cantidad_porcion > 0 AND cantidad_porcion <= 10000 AND unidad IN ('gr', 'ml'))
  );

COMMIT;
