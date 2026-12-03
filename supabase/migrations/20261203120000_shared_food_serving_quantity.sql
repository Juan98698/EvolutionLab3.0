BEGIN;

ALTER TABLE public.alimentos_compartidos
  ADD COLUMN cantidad_porcion numeric(10,3),
  ADD CONSTRAINT alimentos_compartidos_cantidad_porcion_check
    CHECK (cantidad_porcion IS NULL OR (cantidad_porcion > 0 AND cantidad_porcion <= 10000));

GRANT SELECT (cantidad_porcion), INSERT (cantidad_porcion)
  ON public.alimentos_compartidos TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
