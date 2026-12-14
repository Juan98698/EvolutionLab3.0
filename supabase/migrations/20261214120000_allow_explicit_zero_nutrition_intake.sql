BEGIN;

-- A zero consumption is a saved record. NULL remains the marker for a removed record.
CREATE OR REPLACE FUNCTION public.registrar_consumo_nutricional(
  p_cliente_id uuid, p_fecha date, p_clave text, p_datos jsonb, p_modificado_at timestamptz, p_operacion uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  resultado public.registros_consumo_nutricional;
  porcion jsonb;
  campo text;
  cantidad numeric;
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
    FOREACH campo IN ARRAY ARRAY['planeado', 'referencia', 'consumido'] LOOP
      porcion := p_datos->campo;
      IF jsonb_typeof(porcion->'nombre') IS DISTINCT FROM 'string'
        OR length(trim(porcion->>'nombre')) NOT BETWEEN 1 AND 400
        OR jsonb_typeof(porcion->'unidad') IS DISTINCT FROM 'string'
        OR length(trim(porcion->>'unidad')) NOT BETWEEN 1 AND 80
        OR jsonb_typeof(porcion->'cantidad') IS DISTINCT FROM 'number'
      THEN
        RAISE EXCEPTION 'La porción no es válida.' USING ERRCODE = '22023';
      END IF;
      cantidad := (porcion->>'cantidad')::numeric;
      IF cantidad NOT BETWEEN 0.01 AND 100000 AND NOT (campo = 'consumido' AND cantidad = 0) THEN
        RAISE EXCEPTION 'La porción no es válida.' USING ERRCODE = '22023';
      END IF;
      FOREACH nutriente IN ARRAY ARRAY['calorias', 'proteina', 'carbohidratos', 'grasa'] LOOP
        IF jsonb_typeof(porcion->nutriente) IS DISTINCT FROM 'number'
          OR (porcion->>nutriente)::numeric NOT BETWEEN 0 AND 1000000
          OR (cantidad = 0 AND (porcion->>nutriente)::numeric <> 0) THEN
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

COMMIT;
