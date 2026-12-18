-- Definiciones recuperadas del catálogo de PostgreSQL de Evolution Lab.
-- Las migraciones fechadas completan los permisos de estas tablas.
CREATE TABLE public.plantillas_entrenador (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trainer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  nombre text NOT NULL,
  descripcion text,
  objetivo text NOT NULL,
  nivel_atleta text NOT NULL,
  dias_semana integer NOT NULL DEFAULT 4,
  plan_data jsonb NOT NULL,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
CREATE INDEX idx_plantillas_trainer_id ON public.plantillas_entrenador (trainer_id);
ALTER TABLE public.plantillas_entrenador ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.ejercicios_alias (
  alias text PRIMARY KEY,
  nombre_real text NOT NULL,
  created_at timestamptz DEFAULT timezone('utc'::text, now())
);
CREATE INDEX ejercicios_alias_alias_lower_idx ON public.ejercicios_alias (lower(alias));
ALTER TABLE public.ejercicios_alias ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Permitir lectura de alias para todos" ON public.ejercicios_alias
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Permitir lectura pública de alias" ON public.ejercicios_alias
  FOR SELECT TO anon, authenticated USING (true);

ALTER TABLE public.ejercicios_globales
  ADD COLUMN movement_pattern text,
  ADD CONSTRAINT ejercicios_globales_movement_pattern_check
    CHECK (movement_pattern IN (
      'squat', 'hinge', 'push_horizontal', 'push_vertical',
      'pull_horizontal', 'pull_vertical', 'core_transfer'
    ));

ALTER TABLE public.sesiones_ejercicios
  ADD COLUMN feedback_estimulo text,
  ADD COLUMN feedback_recuperacion text,
  ADD CONSTRAINT chk_feedback_estimulo
    CHECK (feedback_estimulo IN ('none', 'good', 'extreme')),
  ADD CONSTRAINT chk_feedback_recuperacion
    CHECK (feedback_recuperacion IN ('recovered', 'just_in_time', 'sore'));
