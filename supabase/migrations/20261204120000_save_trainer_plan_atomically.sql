BEGIN;

CREATE OR REPLACE FUNCTION public.save_trainer_plan(
  p_cliente_id uuid,
  p_plan_id uuid,
  p_crear boolean,
  p_datos_plan jsonb,
  p_fecha_inicio date,
  p_vigencia_dias integer
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor_id uuid := auth.uid();
BEGIN
  IF actor_id IS NULL OR NOT public.es_entrenador(actor_id) THEN
    RAISE EXCEPTION 'Solo un entrenador puede guardar este plan.' USING ERRCODE = '42501';
  END IF;

  -- La fila del perfil serializa los guardados para este atleta y protege el vínculo.
  PERFORM 1 FROM public.profiles
  WHERE id = p_cliente_id AND (
    (id = actor_id AND rol = 'entrenador')
    OR (entrenador_id = actor_id AND rol = 'cliente')
  )
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Este atleta no pertenece a tu equipo.' USING ERRCODE = '42501';
  END IF;

  IF p_plan_id IS NULL OR p_crear IS NULL
    OR jsonb_typeof(p_datos_plan) IS DISTINCT FROM 'object'
    OR p_vigencia_dias IS NULL OR p_vigencia_dias <= 0 THEN
    RAISE EXCEPTION 'Los datos del plan o su vigencia no son válidos.' USING ERRCODE = '22023';
  END IF;

  -- El mismo ID permite reintentar una creación cuya respuesta se perdió.
  UPDATE public.planes
  SET datos_plan = p_datos_plan
  WHERE id = p_plan_id AND cliente_id = p_cliente_id AND activo
    AND (creador_id = actor_id OR (cliente_id = actor_id AND public.es_atleta_vigente(actor_id)));

  IF NOT FOUND THEN
    IF NOT p_crear OR EXISTS (
      SELECT 1 FROM public.planes WHERE cliente_id = p_cliente_id AND activo
    ) THEN
      RAISE EXCEPTION 'El plan activo cambió. Vuelve a abrir el planificador antes de guardar.'
        USING ERRCODE = '40001';
    END IF;

    INSERT INTO public.planes (id, cliente_id, creador_id, datos_plan, activo)
    VALUES (p_plan_id, p_cliente_id, actor_id, p_datos_plan, true);
  END IF;

  UPDATE public.profiles SET fecha_inicio = p_fecha_inicio, vigencia_dias = p_vigencia_dias
  WHERE id = p_cliente_id;

  RETURN p_plan_id;
END;
$$;

REVOKE ALL ON FUNCTION public.save_trainer_plan(uuid, uuid, boolean, jsonb, date, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_trainer_plan(uuid, uuid, boolean, jsonb, date, integer) TO authenticated;

COMMIT;
