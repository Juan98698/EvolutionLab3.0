BEGIN;

ALTER TABLE public.sesiones_historial
  ADD COLUMN IF NOT EXISTS periodization_applied boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.save_session_periodization(
  p_plan_id uuid, p_operation_id text, p_guided boolean, p_expected_plan jsonb, p_datos_plan jsonb
) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  athlete_id uuid := auth.uid();
  session_id uuid;
  applied boolean;
  guided boolean;
  current_plan jsonb;
BEGIN
  IF athlete_id IS NULL OR NOT public.es_atleta_vigente(athlete_id)
    OR p_operation_id IS NULL OR jsonb_typeof(p_datos_plan) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Operación de periodización no autorizada.' USING ERRCODE = '42501';
  END IF;
  SELECT (entrenador_id IS NOT NULL) INTO guided FROM public.profiles WHERE id = athlete_id;
  IF guided IS DISTINCT FROM p_guided THEN RETURN 'stale'; END IF;

  SELECT id, periodization_applied INTO session_id, applied
  FROM public.sesiones_historial
  WHERE cliente_id = athlete_id AND client_operation_id = p_operation_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La sesión aún no está registrada.'; END IF;
  IF applied THEN RETURN 'already_applied'; END IF;

  SELECT datos_plan INTO current_plan FROM public.planes
  WHERE id = p_plan_id AND cliente_id = athlete_id AND activo FOR UPDATE;
  IF NOT FOUND THEN RETURN 'inactive'; END IF;
  IF current_plan IS DISTINCT FROM p_expected_plan THEN RETURN 'stale'; END IF;

  UPDATE public.planes SET datos_plan = p_datos_plan
  WHERE id = p_plan_id AND cliente_id = athlete_id AND activo;
  IF NOT FOUND THEN RAISE EXCEPTION 'No se pudo guardar la periodización.' USING ERRCODE = '42501'; END IF;
  UPDATE public.sesiones_historial SET periodization_applied = true WHERE id = session_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'No se pudo confirmar la periodización de la sesión.' USING ERRCODE = '42501'; END IF;
  RETURN 'saved';
END;
$$;

CREATE OR REPLACE FUNCTION public.save_reviewed_trainer_plan(
  p_cliente_id uuid, p_plan_id uuid, p_expected_plan jsonb, p_datos_plan jsonb,
  p_fecha_inicio date, p_vigencia_dias integer
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE current_plan jsonb;
BEGIN
  -- Match the lock order and relationship check used by save_trainer_plan.
  PERFORM 1 FROM public.profiles
  WHERE id = p_cliente_id AND entrenador_id = auth.uid() AND rol = 'cliente'
    AND public.es_entrenador(auth.uid())
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Este atleta no pertenece a tu equipo.' USING ERRCODE = '42501';
  END IF;

  SELECT datos_plan INTO current_plan FROM public.planes
  WHERE id = p_plan_id AND cliente_id = p_cliente_id AND activo AND creador_id = auth.uid()
  FOR UPDATE;
  IF NOT FOUND OR current_plan IS DISTINCT FROM p_expected_plan THEN
    RAISE EXCEPTION 'El plan cambió. Reabre Planificar para revisar la versión vigente antes de guardar.'
      USING ERRCODE = '40001';
  END IF;

  RETURN public.save_trainer_plan(p_cliente_id, p_plan_id, false, p_datos_plan, p_fecha_inicio, p_vigencia_dias);
END;
$$;

REVOKE ALL ON FUNCTION public.save_session_periodization(uuid, text, boolean, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_session_periodization(uuid, text, boolean, jsonb, jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.save_reviewed_trainer_plan(uuid, uuid, jsonb, jsonb, date, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_reviewed_trainer_plan(uuid, uuid, jsonb, jsonb, date, integer) TO authenticated;

COMMIT;
