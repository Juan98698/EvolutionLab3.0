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

CREATE OR REPLACE FUNCTION public.apply_staff_user_profile() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  metadata jsonb;
  provisioning jsonb;
  actor_id uuid;
  actor_role text;
  requested_role text;
  validity_days integer;
  coach_id uuid;
  training_mode text;
BEGIN
  -- Supabase Auth writes app metadata after inserting the user, in the same
  -- transaction. Read the final Auth row when this deferred trigger fires.
  SELECT raw_user_meta_data->'staff_profile', raw_app_meta_data->'staff_provisioning'
  INTO metadata, provisioning FROM auth.users WHERE id = new.id;
  IF provisioning IS NULL THEN RETURN new; END IF;

  actor_id := (provisioning->>'actor_id')::uuid;
  actor_role := provisioning->>'actor_role';
  requested_role := metadata->>'rol';
  validity_days := (metadata->>'vigencia_dias')::integer;
  training_mode := metadata->>'modalidad';

  -- Lock the actor so authorization cannot change while the profile is saved.
  PERFORM 1 FROM public.profiles WHERE id = actor_id AND rol = actor_role FOR UPDATE;
  IF NOT FOUND OR actor_role NOT IN ('admin', 'entrenador')
    OR requested_role IS NULL OR requested_role NOT IN ('admin', 'entrenador', 'cliente')
    OR validity_days IS NULL OR validity_days NOT BETWEEN 1 AND 9999
    OR training_mode IS NULL OR training_mode NOT IN ('remoto', 'presencial')
    OR (actor_role = 'entrenador' AND (requested_role <> 'cliente' OR validity_days <> 30)) THEN
    RAISE EXCEPTION 'Alta de usuario no autorizada' USING ERRCODE = '42501';
  END IF;

  IF actor_role = 'entrenador' THEN
    coach_id := actor_id;
  ELSIF requested_role = 'cliente' THEN
    coach_id := nullif(metadata->>'entrenador_id', '')::uuid;
  END IF;
  IF coach_id IS NOT NULL THEN
    PERFORM public.assert_trainer_capacity(coach_id, training_mode);
  END IF;

  -- The existing signup trigger created the initial profile in this transaction.
  UPDATE public.profiles SET
    nombre = metadata->>'nombre',
    rol = requested_role,
    objetivo = metadata->>'objetivo',
    vigencia_dias = validity_days,
    entrenador_id = coach_id,
    modalidad = training_mode,
    sexo = coalesce(metadata->>'sexo', 'masculino'),
    marca = CASE WHEN requested_role = 'entrenador' THEN metadata->'marca' END,
    onboarding_completado = true
  WHERE id = new.id;
  IF NOT FOUND THEN RAISE EXCEPTION 'No se pudo guardar el perfil de la nueva cuenta'; END IF;

  RETURN new;
END $$;
REVOKE ALL ON FUNCTION public.apply_staff_user_profile() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS apply_staff_user_profile ON auth.users;
CREATE CONSTRAINT TRIGGER apply_staff_user_profile
AFTER INSERT ON auth.users DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW WHEN (new.raw_user_meta_data ? 'staff_profile')
EXECUTE FUNCTION public.apply_staff_user_profile();

COMMIT;
