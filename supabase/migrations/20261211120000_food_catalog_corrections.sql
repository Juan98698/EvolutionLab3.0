BEGIN;

CREATE FUNCTION public.clave_correccion_alimento(p_id text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SET search_path = '' AS $$
  SELECT CASE
    WHEN p_id ~ '^(label|off|shared)_(\d{8}|\d{12,14})$'
      AND public.valid_food_gtin(lpad(split_part(p_id, '_', 2), 14, '0'))
      THEN lpad(split_part(p_id, '_', 2), 14, '0')
    WHEN p_id ~ '^evo_(food|custom)_[0-9]+$' OR left(p_id, 4) = 'off_' THEN p_id
  END;
$$;

CREATE TABLE public.correcciones_alimentos (
  clave text PRIMARY KEY CHECK (char_length(clave) BETWEEN 1 AND 140),
  alimento_id text NOT NULL,
  nombre text NOT NULL CHECK (char_length(btrim(nombre)) BETWEEN 1 AND 240),
  marca text CHECK (char_length(marca) <= 120),
  grupo text NOT NULL CHECK (grupo IN (
    'Carnes y Aves', 'Pescados y Mariscos', 'Huevos', 'Lácteos y Quesos', 'Cereales y Tubérculos',
    'Legumbres', 'Grasas y Frutos Secos', 'Frutas', 'Verduras', 'Suplementación', 'Bebidas y Varios', 'Mis Alimentos'
  )),
  unidad text NOT NULL CHECK (unidad IN (
    'gr','ml','u','Tajada','rebanada','scoop','cucharada','cucharadita','Taza','vaso','tableta','sobre','capsula','cápsula'
  )),
  cantidad_base numeric(8,3) NOT NULL CHECK (cantidad_base BETWEEN 0.001 AND 10000),
  cantidad_porcion numeric(8,3) CHECK (cantidad_porcion BETWEEN 0.001 AND 10000),
  unidades_porcion numeric(8,3) CHECK (unidades_porcion BETWEEN 0.001 AND 10000),
  cucharas_porcion numeric(8,3) CHECK (cucharas_porcion BETWEEN 0.001 AND 10000),
  calorias numeric(9,3) NOT NULL CHECK (calorias BETWEEN 0 AND 100000),
  proteina numeric(8,3) NOT NULL CHECK (proteina BETWEEN 0 AND 10000),
  carbohidratos numeric(8,3) NOT NULL CHECK (carbohidratos BETWEEN 0 AND 10000),
  grasa numeric(8,3) NOT NULL CHECK (grasa BETWEEN 0 AND 10000),
  version integer NOT NULL CHECK (version > 0),
  actualizado_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (unidad <> 'gr' OR (calorias <= cantidad_base * 10 AND proteina + carbohidratos + grasa <= cantidad_base * 1.05)),
  CHECK (unidades_porcion IS NULL OR (unidad = 'gr' AND cantidad_porcion IS NOT NULL AND cucharas_porcion IS NULL)),
  CHECK (cucharas_porcion IS NULL OR (unidad = 'gr' AND cantidad_porcion IS NOT NULL))
);

ALTER TABLE public.correcciones_alimentos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.correcciones_alimentos FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.correcciones_alimentos TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.correcciones_alimentos TO service_role;

CREATE POLICY entrenadores_consultan_correcciones_alimentos ON public.correcciones_alimentos
  FOR SELECT TO authenticated USING ((SELECT public.es_entrenador_o_admin(auth.uid())));

CREATE FUNCTION public.guardar_correccion_alimento(p_reporte_id uuid, p_version integer, p_ficha jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  reporte public.reportes_alimentos%ROWTYPE;
  clave_catalogo text;
  version_actual integer;
  datos record;
BEGIN
  IF (SELECT public.es_admin(auth.uid())) IS NOT TRUE THEN
    RAISE EXCEPTION 'Solo administración puede corregir el catálogo.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO STRICT reporte FROM public.reportes_alimentos WHERE id = p_reporte_id FOR UPDATE;
  clave_catalogo := public.clave_correccion_alimento(reporte.alimento_id);
  IF clave_catalogo IS NULL THEN
    RAISE EXCEPTION 'La ficha no pertenece al catálogo compartido.' USING ERRCODE = '22023';
  END IF;

  -- Serialize edits from separate reports about the same food.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('food-correction:' || clave_catalogo, 0));
  SELECT version INTO version_actual FROM public.correcciones_alimentos WHERE clave = clave_catalogo;
  IF p_version IS DISTINCT FROM coalesce(version_actual, 0) THEN
    RAISE EXCEPTION 'La ficha cambió mientras se estaba revisando.' USING ERRCODE = '40001';
  END IF;

  SELECT * INTO datos FROM pg_catalog.jsonb_to_record(p_ficha) AS ficha(
    grupo text, unidad text, cantidad_base numeric, cantidad_porcion numeric, unidades_porcion numeric,
    cucharas_porcion numeric, calorias numeric, proteina numeric, carbohidratos numeric, grasa numeric
  );

  INSERT INTO public.correcciones_alimentos (clave, alimento_id, nombre, marca, grupo, unidad, cantidad_base,
    cantidad_porcion, unidades_porcion, cucharas_porcion, calorias, proteina, carbohidratos, grasa, version)
  VALUES (clave_catalogo, reporte.alimento_id, reporte.ficha->>'nombre', left(reporte.ficha->>'marca', 120),
    datos.grupo, datos.unidad, datos.cantidad_base, datos.cantidad_porcion, datos.unidades_porcion,
    datos.cucharas_porcion, datos.calorias, datos.proteina, datos.carbohidratos, datos.grasa, p_version + 1)
  ON CONFLICT (clave) DO UPDATE SET
    unidad = excluded.unidad, cantidad_base = excluded.cantidad_base, cantidad_porcion = excluded.cantidad_porcion,
    unidades_porcion = excluded.unidades_porcion, cucharas_porcion = excluded.cucharas_porcion,
    calorias = excluded.calorias, proteina = excluded.proteina, carbohidratos = excluded.carbohidratos,
    grasa = excluded.grasa, version = excluded.version, actualizado_at = pg_catalog.clock_timestamp();

  UPDATE public.reportes_alimentos SET revisado = true WHERE id = reporte.id;
END;
$$;

REVOKE ALL ON FUNCTION public.clave_correccion_alimento(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guardar_correccion_alimento(uuid, integer, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guardar_correccion_alimento(uuid, integer, jsonb) TO authenticated;

COMMIT;
