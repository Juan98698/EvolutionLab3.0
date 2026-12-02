BEGIN;

CREATE FUNCTION public.valid_food_gtin(code text)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT SET search_path = '' AS $$
  SELECT CASE WHEN code ~ '^[0-9]{14}$' AND code <> '00000000000000' THEN
    (SELECT sum(substring(code, position, 1)::integer * CASE WHEN position % 2 = 1 THEN 3 ELSE 1 END) % 10 = 0
      FROM pg_catalog.generate_series(1, 14) AS digits(position))
  ELSE false END;
$$;

CREATE TABLE public.alimentos_compartidos (
  codigo_barras text PRIMARY KEY CHECK (public.valid_food_gtin(codigo_barras)),
  nombre text NOT NULL CHECK (char_length(trim(nombre)) BETWEEN 2 AND 120),
  marca text NOT NULL DEFAULT '' CHECK (char_length(marca) <= 80),
  grupo text NOT NULL CHECK (grupo IN (
    'Carnes y Aves', 'Pescados y Mariscos', 'Huevos', 'Lácteos y Quesos', 'Cereales y Tubérculos',
    'Legumbres', 'Grasas y Frutos Secos', 'Frutas', 'Verduras', 'Suplementación', 'Bebidas y Varios', 'Mis Alimentos'
  )),
  unidad text NOT NULL CHECK (unidad IN ('gr', 'ml')),
  cantidad_base numeric(8,3) NOT NULL CHECK (cantidad_base > 0 AND cantidad_base <= 10000),
  calorias numeric(9,3) NOT NULL CHECK (calorias BETWEEN 0 AND cantidad_base * 10),
  proteina numeric(8,3) NOT NULL CHECK (proteina >= 0),
  carbohidratos numeric(8,3) NOT NULL CHECK (carbohidratos >= 0),
  grasa numeric(8,3) NOT NULL CHECK (grasa >= 0),
  revisado_por uuid DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE SET NULL,
  revisado_en timestamptz NOT NULL DEFAULT now(),
  busqueda text GENERATED ALWAYS AS (translate(lower(nombre || ' ' || marca), 'áéíóúüñ', 'aeiouun')) STORED,
  CHECK (proteina + carbohidratos + grasa <= cantidad_base * CASE WHEN unidad = 'gr' THEN 1.05 ELSE 1.6 END)
);

ALTER TABLE public.alimentos_compartidos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.alimentos_compartidos FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.valid_food_gtin(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.valid_food_gtin(text) TO authenticated, service_role;
GRANT SELECT (codigo_barras, nombre, marca, grupo, unidad, cantidad_base, calorias, proteina, carbohidratos, grasa, busqueda)
  ON public.alimentos_compartidos TO authenticated;
GRANT INSERT (codigo_barras, nombre, marca, grupo, unidad, cantidad_base, calorias, proteina, carbohidratos, grasa)
  ON public.alimentos_compartidos TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.alimentos_compartidos TO service_role;

CREATE POLICY entrenadores_consultan_alimentos_compartidos ON public.alimentos_compartidos
  FOR SELECT TO authenticated USING ((SELECT public.es_entrenador_o_admin(auth.uid())));
CREATE POLICY entrenadores_publican_alimentos_compartidos ON public.alimentos_compartidos
  FOR INSERT TO authenticated WITH CHECK (
    revisado_por = (SELECT auth.uid()) AND (SELECT public.es_entrenador_o_admin(auth.uid()))
  );

COMMIT;
