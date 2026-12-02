BEGIN;

ALTER TABLE public.alimentos_compartidos
  ADD COLUMN porcion_cucharas numeric(6,3),
  ADD CONSTRAINT alimentos_compartidos_porcion_preparada_check CHECK (
    porcion_cucharas IS NULL OR (unidad = 'gr' AND porcion_cucharas > 0 AND porcion_cucharas <= 100)
  );

ALTER TABLE public.alimentos_personalizados
  ADD COLUMN porcion_cucharas numeric(6,3),
  ADD CONSTRAINT alimentos_personalizados_porcion_preparada_check CHECK (
    porcion_cucharas IS NULL OR (
      unidad IS NOT DISTINCT FROM 'gr' AND cantidad_porcion IS NOT NULL
      AND porcion_cucharas > 0 AND porcion_cucharas <= 100
    )
  );

GRANT SELECT (porcion_cucharas), INSERT (porcion_cucharas), UPDATE (porcion_cucharas)
  ON public.alimentos_compartidos TO authenticated;

-- The original reviewer may add a missing scoop measure once. Existing macros and weights remain immutable.
CREATE POLICY revisor_completa_porcion_preparada ON public.alimentos_compartidos
  FOR UPDATE TO authenticated
  USING (porcion_cucharas IS NULL AND revisado_por = (SELECT auth.uid()) AND (SELECT public.es_entrenador_o_admin(auth.uid())))
  WITH CHECK (porcion_cucharas IS NOT NULL AND revisado_por = (SELECT auth.uid()) AND (SELECT public.es_entrenador_o_admin(auth.uid())));

NOTIFY pgrst, 'reload schema';

COMMIT;
