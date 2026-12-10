BEGIN;

CREATE FUNCTION public.version_nutrition_plan() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- Serialize concurrent creation for the same athlete, without rewriting older plans.
  IF NEW.activo AND (TG_OP = 'INSERT' OR NOT OLD.activo OR OLD.cliente_id <> NEW.cliente_id) THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('nutrition:' || NEW.cliente_id::text, 0));
    IF EXISTS (
      SELECT 1 FROM public.planes_nutricionales
      WHERE cliente_id = NEW.cliente_id AND activo AND id <> NEW.id
    ) THEN
      RAISE EXCEPTION 'Ya existe una dieta activa para este atleta.' USING ERRCODE = '23505';
    END IF;
  END IF;

  NEW.updated_at := pg_catalog.clock_timestamp();
  IF TG_OP = 'UPDATE' THEN
    NEW.updated_at := greatest(NEW.updated_at, OLD.updated_at + interval '1 microsecond');
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.version_nutrition_plan() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER version_nutrition_plan
BEFORE INSERT OR UPDATE ON public.planes_nutricionales
FOR EACH ROW EXECUTE FUNCTION public.version_nutrition_plan();

COMMIT;
