BEGIN;

CREATE TABLE public.registros_consumo_nutricional (
  cliente_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  fecha date NOT NULL,
  clave text NOT NULL CHECK (length(clave) BETWEEN 1 AND 400),
  datos jsonb CHECK (datos IS NULL OR (
    jsonb_typeof(datos) = 'object' AND octet_length(datos::text) <= 6000
    AND datos ?& ARRAY['comida', 'planeado', 'referencia', 'consumido']
    AND jsonb_typeof(datos->'comida') = 'string'
    AND jsonb_typeof(datos->'planeado') = 'object'
    AND jsonb_typeof(datos->'referencia') = 'object'
    AND jsonb_typeof(datos->'consumido') = 'object'
  )),
  modificado_at timestamptz NOT NULL,
  operacion uuid NOT NULL,
  PRIMARY KEY (cliente_id, fecha, clave)
);

ALTER TABLE public.registros_consumo_nutricional ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.registros_consumo_nutricional FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.registros_consumo_nutricional TO authenticated, service_role;

CREATE POLICY leer_consumo_propio_o_del_equipo ON public.registros_consumo_nutricional
FOR SELECT TO authenticated USING (
  cliente_id = (SELECT auth.uid()) OR (
    datos IS NOT NULL AND public.es_entrenador((SELECT auth.uid())) AND EXISTS (
      SELECT 1 FROM public.profiles p WHERE p.id = cliente_id AND p.entrenador_id = (SELECT auth.uid())
    )
  )
);

CREATE FUNCTION public.registrar_consumo_nutricional(
  p_cliente_id uuid, p_fecha date, p_clave text, p_datos jsonb, p_modificado_at timestamptz, p_operacion uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  resultado public.registros_consumo_nutricional;
  porcion jsonb;
  nutriente text;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_cliente_id THEN
    RAISE EXCEPTION 'Solo el titular puede registrar su consumo.' USING ERRCODE = '42501';
  END IF;

  IF p_fecha IS NULL OR p_fecha < DATE '2000-01-01'
    OR p_fecha > (now() AT TIME ZONE 'UTC')::date + 1
    OR p_modificado_at IS NULL OR NOT isfinite(p_modificado_at)
    OR p_modificado_at > now() + interval '5 minutes' OR p_operacion IS NULL THEN
    RAISE EXCEPTION 'La fecha del registro no es válida.' USING ERRCODE = '22023';
  END IF;

  IF p_datos IS NOT NULL THEN
    FOR porcion IN SELECT p_datos->key FROM unnest(ARRAY['planeado', 'referencia', 'consumido']) AS key LOOP
      IF jsonb_typeof(porcion->'nombre') IS DISTINCT FROM 'string'
        OR length(trim(porcion->>'nombre')) NOT BETWEEN 1 AND 400
        OR jsonb_typeof(porcion->'unidad') IS DISTINCT FROM 'string'
        OR length(trim(porcion->>'unidad')) NOT BETWEEN 1 AND 80
        OR jsonb_typeof(porcion->'cantidad') IS DISTINCT FROM 'number'
        OR (porcion->>'cantidad')::numeric NOT BETWEEN 0.01 AND 100000 THEN
        RAISE EXCEPTION 'La porción no es válida.' USING ERRCODE = '22023';
      END IF;
      FOREACH nutriente IN ARRAY ARRAY['calorias', 'proteina', 'carbohidratos', 'grasa'] LOOP
        IF jsonb_typeof(porcion->nutriente) IS DISTINCT FROM 'number'
          OR (porcion->>nutriente)::numeric NOT BETWEEN 0 AND 1000000 THEN
          RAISE EXCEPTION 'Los nutrientes no son válidos.' USING ERRCODE = '22023';
        END IF;
      END LOOP;
    END LOOP;
  END IF;

  INSERT INTO public.registros_consumo_nutricional AS previo
    (cliente_id, fecha, clave, datos, modificado_at, operacion)
  VALUES (p_cliente_id, p_fecha, p_clave, p_datos, p_modificado_at, p_operacion)
  ON CONFLICT (cliente_id, fecha, clave) DO UPDATE SET
    datos = EXCLUDED.datos, modificado_at = EXCLUDED.modificado_at, operacion = EXCLUDED.operacion
  WHERE (previo.modificado_at, previo.operacion) < (EXCLUDED.modificado_at, EXCLUDED.operacion)
  RETURNING * INTO resultado;

  IF NOT FOUND THEN
    SELECT * INTO STRICT resultado FROM public.registros_consumo_nutricional
      WHERE cliente_id = p_cliente_id AND fecha = p_fecha AND clave = p_clave;
  END IF;
  RETURN to_jsonb(resultado);
END;
$$;

REVOKE ALL ON FUNCTION public.registrar_consumo_nutricional(uuid, date, text, jsonb, timestamptz, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.registrar_consumo_nutricional(uuid, date, text, jsonb, timestamptz, uuid) TO authenticated;

COMMIT;
