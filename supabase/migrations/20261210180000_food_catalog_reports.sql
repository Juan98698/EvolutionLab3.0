BEGIN;

CREATE TABLE public.reportes_alimentos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  alimento_id text NOT NULL CHECK (char_length(alimento_id) BETWEEN 1 AND 140),
  tipo text NOT NULL CHECK (tipo IN ('macros', 'porcion', 'unidad')),
  detalle text NOT NULL DEFAULT '' CHECK (char_length(detalle) <= 800),
  ficha jsonb NOT NULL CHECK (
    jsonb_typeof(ficha) = 'object' AND octet_length(ficha::text) <= 4096
    AND jsonb_typeof(ficha->'nombre') IS NOT DISTINCT FROM 'string'
    AND char_length(btrim(ficha->>'nombre')) BETWEEN 1 AND 240
  ),
  autor_id uuid DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE SET NULL,
  creado_at timestamptz NOT NULL DEFAULT now(),
  revisado boolean NOT NULL DEFAULT false
);

ALTER TABLE public.reportes_alimentos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.reportes_alimentos FROM PUBLIC, anon, authenticated;
GRANT INSERT (alimento_id, tipo, detalle, ficha) ON public.reportes_alimentos TO authenticated;
GRANT SELECT (id, alimento_id, tipo, detalle, ficha, creado_at, revisado), UPDATE (revisado)
  ON public.reportes_alimentos TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reportes_alimentos TO service_role;

CREATE UNIQUE INDEX reportes_alimentos_pendientes_unicos
  ON public.reportes_alimentos (autor_id, alimento_id, tipo) WHERE NOT revisado;
CREATE INDEX reportes_alimentos_cola
  ON public.reportes_alimentos (revisado, creado_at DESC, id);

CREATE POLICY entrenadores_envian_reportes_alimentos ON public.reportes_alimentos
  FOR INSERT TO authenticated WITH CHECK (
    autor_id = (SELECT auth.uid()) AND NOT revisado
    AND (SELECT public.es_entrenador_o_admin(auth.uid()))
  );
CREATE POLICY administradores_leen_reportes_alimentos ON public.reportes_alimentos
  FOR SELECT TO authenticated USING ((SELECT public.es_admin(auth.uid())));
CREATE POLICY administradores_revisan_reportes_alimentos ON public.reportes_alimentos
  FOR UPDATE TO authenticated USING ((SELECT public.es_admin(auth.uid())))
  WITH CHECK ((SELECT public.es_admin(auth.uid())));

COMMIT;
