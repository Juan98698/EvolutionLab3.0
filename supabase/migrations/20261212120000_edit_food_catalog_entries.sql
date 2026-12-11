BEGIN;

ALTER TABLE public.reportes_alimentos DROP CONSTRAINT reportes_alimentos_tipo_check;
ALTER TABLE public.reportes_alimentos ADD CONSTRAINT reportes_alimentos_tipo_check
  CHECK (tipo IN ('nombre', 'macros', 'porcion', 'unidad'));
GRANT SELECT (autor_id) ON public.reportes_alimentos TO authenticated;

ALTER TABLE public.correcciones_alimentos
  ADD COLUMN propietario_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  ADD CONSTRAINT correcciones_alimentos_biblioteca_check CHECK (
    (propietario_id IS NULL AND left(alimento_id, 9) <> 'personal_') OR
    (propietario_id IS NOT NULL AND left(alimento_id, 9) = 'personal_'
      AND clave = propietario_id::text || ':' || alimento_id)
  );

DROP POLICY entrenadores_consultan_correcciones_alimentos ON public.correcciones_alimentos;
CREATE POLICY entrenadores_consultan_correcciones_alimentos ON public.correcciones_alimentos
  FOR SELECT TO authenticated USING (
    (SELECT public.es_admin(auth.uid())) OR (
      (SELECT public.es_entrenador_o_admin(auth.uid()))
      AND (propietario_id IS NULL OR propietario_id = (SELECT auth.uid()))
    )
  );

CREATE FUNCTION public.aplicar_edicion_alimento(p_alimento_id text, p_propietario_id uuid, p_version integer, p_ficha jsonb)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  clave_ficha text;
  actual public.correcciones_alimentos%ROWTYPE;
  datos record;
BEGIN
  IF p_propietario_id IS NOT NULL AND p_alimento_id ~ '^personal_[A-Za-z0-9_-]{1,80}$' THEN
    clave_ficha := p_propietario_id::text || ':' || p_alimento_id;
  ELSIF p_propietario_id IS NULL THEN
    clave_ficha := public.clave_correccion_alimento(p_alimento_id);
  END IF;
  IF clave_ficha IS NULL OR char_length(clave_ficha) > 140 THEN
    RAISE EXCEPTION 'No se pudo identificar la ficha.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('food-correction:' || clave_ficha, 0));
  SELECT * INTO actual FROM public.correcciones_alimentos WHERE clave = clave_ficha;
  IF p_version IS DISTINCT FROM coalesce(actual.version, 0) THEN
    RAISE EXCEPTION 'La ficha cambió mientras se estaba revisando.' USING ERRCODE = '40001';
  END IF;

  SELECT * INTO datos FROM pg_catalog.jsonb_to_record(p_ficha) AS ficha(
    nombre text, marca text, grupo text, unidad text, cantidad_base numeric, cantidad_porcion numeric,
    unidades_porcion numeric, cucharas_porcion numeric, calorias numeric, proteina numeric,
    carbohidratos numeric, grasa numeric
  );

  INSERT INTO public.correcciones_alimentos (clave, alimento_id, propietario_id, nombre, marca, grupo, unidad,
    cantidad_base, cantidad_porcion, unidades_porcion, cucharas_porcion, calorias, proteina, carbohidratos, grasa, version)
  VALUES (clave_ficha, p_alimento_id, p_propietario_id, btrim(datos.nombre), nullif(btrim(datos.marca), ''),
    datos.grupo, datos.unidad, datos.cantidad_base, datos.cantidad_porcion, datos.unidades_porcion,
    datos.cucharas_porcion, datos.calorias, datos.proteina, datos.carbohidratos, datos.grasa, p_version + 1)
  ON CONFLICT (clave) DO UPDATE SET
    nombre = excluded.nombre, marca = excluded.marca, grupo = excluded.grupo,
    unidad = excluded.unidad, cantidad_base = excluded.cantidad_base, cantidad_porcion = excluded.cantidad_porcion,
    unidades_porcion = excluded.unidades_porcion, cucharas_porcion = excluded.cucharas_porcion,
    calorias = excluded.calorias, proteina = excluded.proteina, carbohidratos = excluded.carbohidratos,
    grasa = excluded.grasa, version = excluded.version, actualizado_at = pg_catalog.clock_timestamp();
END;
$$;

CREATE OR REPLACE FUNCTION public.guardar_correccion_alimento(p_reporte_id uuid, p_version integer, p_ficha jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  reporte public.reportes_alimentos%ROWTYPE;
  propietario uuid;
  actual public.correcciones_alimentos%ROWTYPE;
BEGIN
  IF (SELECT public.es_admin(auth.uid())) IS NOT TRUE THEN
    RAISE EXCEPTION 'Solo administración puede corregir el catálogo.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO STRICT reporte FROM public.reportes_alimentos WHERE id = p_reporte_id FOR UPDATE;
  IF left(reporte.alimento_id, 9) = 'personal_' THEN
    propietario := reporte.autor_id;
    IF propietario IS NULL OR EXISTS (
      SELECT 1 FROM public.alimentos_personalizados a
      WHERE a.id::text = substr(reporte.alimento_id, 10) AND a.creador_id IS DISTINCT FROM propietario
    ) THEN
      RAISE EXCEPTION 'La ficha personal no pertenece al autor del reporte.' USING ERRCODE = '22023';
    END IF;
  END IF;

  SELECT * INTO actual FROM public.correcciones_alimentos
  WHERE clave = CASE WHEN propietario IS NOT NULL THEN propietario::text || ':' || reporte.alimento_id
    ELSE public.clave_correccion_alimento(reporte.alimento_id) END;
  -- Los clientes anteriores todavía envían solo las cantidades nutricionales.
  PERFORM public.aplicar_edicion_alimento(reporte.alimento_id, propietario, p_version,
    pg_catalog.jsonb_build_object(
      'nombre', coalesce(actual.nombre, reporte.ficha->>'nombre'),
      'marca', CASE WHEN actual.version IS NULL THEN left(reporte.ficha->>'marca', 120) ELSE actual.marca END
    ) || p_ficha);
  UPDATE public.reportes_alimentos SET revisado = true WHERE id = reporte.id;
END;
$$;

CREATE FUNCTION public.editar_ficha_alimento(p_alimento_id text, p_propietario_id uuid, p_version integer, p_ficha jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF (SELECT public.es_admin(auth.uid())) IS NOT TRUE THEN
    RAISE EXCEPTION 'Solo administración puede corregir el catálogo.' USING ERRCODE = '42501';
  END IF;
  IF p_propietario_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.alimentos_personalizados a
    WHERE 'personal_' || a.id::text = p_alimento_id AND a.creador_id = p_propietario_id
  ) THEN
    RAISE EXCEPTION 'La ficha no está disponible en esa biblioteca.' USING ERRCODE = '22023';
  END IF;
  PERFORM public.aplicar_edicion_alimento(p_alimento_id, p_propietario_id, p_version, p_ficha);
END;
$$;

CREATE FUNCTION public.buscar_alimentos_personales_admin(p_busqueda text, p_offset integer DEFAULT 0)
RETURNS TABLE (alimento jsonb, propietario_id uuid, propietario_nombre text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  termino text := translate(lower(btrim(p_busqueda)), 'áéíóúüñ', 'aeiouun');
BEGIN
  IF (SELECT public.es_admin(auth.uid())) IS NOT TRUE THEN
    RAISE EXCEPTION 'Solo administración puede consultar las bibliotecas.' USING ERRCODE = '42501';
  END IF;
  IF termino IS NULL OR char_length(termino) NOT BETWEEN 2 AND 120 THEN RETURN; END IF;

  RETURN QUERY
    SELECT pg_catalog.jsonb_build_object(
      'id', a.id::text, 'nombre', coalesce(c.nombre, a.nombre),
      'marca', CASE WHEN c.version IS NULL THEN a.marca ELSE c.marca END,
      'grupo', coalesce(c.grupo, a.grupo, 'Mis Alimentos'), 'codigoBarras', a.codigo_barras,
      'unidad', coalesce(c.unidad, a.unidad), 'cantidadBase', coalesce(c.cantidad_base, a.cantidad_base),
      'cantidadPorcion', CASE WHEN c.version IS NULL THEN a.cantidad_porcion ELSE c.cantidad_porcion END,
      'cucharasPorcion', CASE WHEN c.version IS NULL THEN a.porcion_cucharas ELSE c.cucharas_porcion END,
      'unidadesPorcion', c.unidades_porcion, 'caloriasBase', coalesce(c.calorias, a.calorias),
      'proteinaBase', coalesce(c.proteina, a.proteina), 'carbohidratosBase', coalesce(c.carbohidratos, a.carbohidratos),
      'grasaBase', coalesce(c.grasa, a.grasa), 'esPersonalizado', true
    ), a.creador_id, p.nombre
    FROM public.alimentos_personalizados a
    JOIN public.profiles p ON p.id = a.creador_id
    LEFT JOIN public.correcciones_alimentos c ON c.clave = a.creador_id::text || ':personal_' || a.id::text
    WHERE strpos(translate(lower(concat_ws(' ', a.nombre, a.marca, c.nombre, c.marca)), 'áéíóúüñ', 'aeiouun'), termino) > 0
      OR (termino ~ '^[0-9]{8,14}$' AND a.codigo_barras = lpad(termino, 14, '0'))
    ORDER BY coalesce(c.nombre, a.nombre), a.id
    LIMIT 21 OFFSET greatest(coalesce(p_offset, 0), 0);
END;
$$;

REVOKE ALL ON FUNCTION public.aplicar_edicion_alimento(text, uuid, integer, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.editar_ficha_alimento(text, uuid, integer, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.buscar_alimentos_personales_admin(text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.editar_ficha_alimento(text, uuid, integer, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.buscar_alimentos_personales_admin(text, integer) TO authenticated;

COMMIT;
