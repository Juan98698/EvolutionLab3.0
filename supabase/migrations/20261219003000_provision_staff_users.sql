BEGIN;

-- Existing profiles may have a null modality. The trainer panel counts them as remote.
CREATE OR REPLACE FUNCTION public.assert_trainer_capacity(p_coach uuid, p_modality text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE coach public.profiles; total int; same_modality int; max_clients int;
BEGIN
  SELECT * INTO coach FROM public.profiles WHERE id = p_coach AND rol = 'entrenador' FOR UPDATE;
  IF NOT FOUND OR coach.suscripcion_estado IN ('expirado','cancelado') OR coach.suscripcion_expira_at < now() THEN RAISE EXCEPTION 'La membresía del entrenador no está disponible'; END IF;
  SELECT count(*), count(*) FILTER (WHERE coalesce(modalidad, 'remoto') = coalesce(p_modality, 'remoto')) INTO total, same_modality FROM public.profiles WHERE entrenador_id = p_coach;
  max_clients := CASE coach.suscripcion_plan WHEN 'profesional' THEN 2147483647 WHEN 'intermedio' THEN 10 WHEN 'iniciacion' THEN 2 ELSE 2 END;
  IF total >= max_clients OR (coalesce(coach.suscripcion_plan,'free') = 'free' AND same_modality >= 1) THEN RAISE EXCEPTION 'El entrenador ha alcanzado el límite de atletas de su plan'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.assert_trainer_capacity(uuid,text) FROM PUBLIC, anon, authenticated;

-- Staff provisioning is available only after this migration, through the server.
CREATE OR REPLACE FUNCTION public.check_staff_user_creation(
  p_actor_id uuid, p_actor_role text, p_trainer_id uuid, p_modality text
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_actor_role IS NULL OR p_actor_role NOT IN ('admin', 'entrenador')
    OR NOT EXISTS (
      SELECT 1 FROM public.profiles WHERE id = p_actor_id AND rol = p_actor_role
    ) OR (p_actor_role = 'entrenador' AND p_trainer_id IS DISTINCT FROM p_actor_id) THEN
    RETURN 'forbidden';
  END IF;

  IF p_trainer_id IS NOT NULL THEN
    BEGIN
      PERFORM public.assert_trainer_capacity(p_trainer_id, p_modality);
    EXCEPTION WHEN raise_exception THEN
      RETURN 'trainer_unavailable';
    END;
  END IF;

  RETURN 'allowed';
END $$;
REVOKE ALL ON FUNCTION public.check_staff_user_creation(uuid, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_staff_user_creation(uuid, text, uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  metadata jsonb := new.raw_user_meta_data;
  -- Only the Auth Admin API can set app metadata.
  provisioning jsonb := new.raw_app_meta_data->'staff_provisioning';
  actor_id uuid;
  actor_role text;
  requested_role text := metadata->>'rol';
  validity_days integer;
  coach_id uuid;
  training_mode text := CASE WHEN metadata->>'modalidad' = 'presencial' THEN 'presencial' ELSE 'remoto' END;
BEGIN
  IF provisioning IS NOT NULL THEN
    actor_id := (provisioning->>'actor_id')::uuid;
    actor_role := provisioning->>'actor_role';
    validity_days := (metadata->>'vigencia_dias')::integer;

    -- Recheck the current DB role inside the Auth transaction. Lock the actor
    -- against concurrent role changes, and let the profile trigger check quotas.
    PERFORM 1 FROM public.profiles WHERE id = actor_id AND rol = actor_role FOR UPDATE;
    IF NOT FOUND OR actor_role NOT IN ('admin', 'entrenador')
      OR requested_role IS NULL OR requested_role NOT IN ('admin', 'entrenador', 'cliente')
      OR validity_days IS NULL OR validity_days NOT BETWEEN 1 AND 9999
      OR (actor_role = 'entrenador' AND (requested_role <> 'cliente' OR validity_days <> 30)) THEN
      RAISE EXCEPTION 'Alta de usuario no autorizada' USING ERRCODE = '42501';
    END IF;

    IF actor_role = 'entrenador' THEN
      coach_id := actor_id;
    ELSIF requested_role = 'cliente' THEN
      coach_id := nullif(metadata->>'entrenador_id', '')::uuid;
    END IF;

    INSERT INTO public.profiles (
      id, email, nombre, rol, objetivo, vigencia_dias, entrenador_id,
      modalidad, sexo, marca, onboarding_completado
    ) VALUES (
      new.id, new.email, metadata->>'nombre', requested_role, metadata->>'objetivo',
      validity_days, coach_id, training_mode, coalesce(metadata->>'sexo', 'masculino'),
      CASE WHEN requested_role = 'entrenador' THEN metadata->'marca' END, true
    );
    RETURN new;
  END IF;

  -- Keep the public signup and its invitation flow on their existing defaults.
  IF requested_role IS NULL OR requested_role NOT IN ('cliente', 'entrenador') THEN
    requested_role := 'cliente';
  END IF;
  IF requested_role = 'cliente' AND nullif(metadata->>'entrenador_id', '') IS NOT NULL THEN
    SELECT id INTO coach_id FROM public.profiles
    WHERE id = (metadata->>'entrenador_id')::uuid AND rol = 'entrenador';
    IF coach_id IS NULL THEN RAISE EXCEPTION 'Invitación de entrenador no válida'; END IF;
  END IF;

  INSERT INTO public.profiles (
    id, email, nombre, rol, objetivo, vigencia_dias, entrenador_id, modalidad, onboarding_completado
  ) VALUES (
    new.id, new.email, coalesce(nullif(metadata->>'nombre', ''), 'Nuevo Atleta'),
    requested_role, metadata->>'objetivo', 30, coach_id, training_mode,
    coalesce(metadata->>'rol' IN ('cliente', 'entrenador'), false)
  );
  RETURN new;
END $$;

COMMIT;
