// Interfaces TypeScript para la base de datos de Supabase de Evolution Lab

export interface Profile {
  id: string; // uuid
  email: string;
  nombre: string;
  rol: 'admin' | 'entrenador' | 'cliente';
  objetivo?: string | null;
  fecha_inicio?: string | null; // date
  vigencia_dias?: number;
  created_at?: string;
  filosofia?: FilosofiaPilar[] | null;
  marca?: MarcaConfig | null;
  logo_url?: string | null;
  entrenador_id?: string | null;
  suscripcion_plan?: 'free' | 'iniciacion' | 'intermedio' | 'profesional' | 'premium';
  suscripcion_estado?: 'activo' | 'expirado' | 'cancelado';
  suscripcion_expira_at?: string | null;
  billing_payment_id?: string | null;
  insignias_custom?: any[] | null;
  modalidad?: 'remoto' | 'presencial';
  sexo?: 'masculino' | 'femenino';
  onboarding_completado?: boolean;
}

export interface FilosofiaPilar {
  id: string;
  titulo: string;
  descripcion: string;
  icono: string; // emoji or icon name
}

export interface MarcaConfig {
  nombre_display: string;
  color_primario: string;
  color_secundario: string;
  tipografia: 'Inter' | 'Outfit' | 'Montserrat' | 'Bebas Neue' | 'Oswald' | 'Orbitron' | 'Rajdhani' | 'Chakra Petch';
  eslogan?: string;
  whatsapp?: string;
  instagram?: string;
}

export interface Plan {
  id: string; // uuid
  cliente_id: string;
  creador_id?: string | null; // uuid
  activo: boolean;
  datos_plan: PlanData;
  created_at?: string;
}

export interface PlanData {
  portada?: {
    userName?: string;
    userGoal?: string;
    startDate?: string;
    planVigenciaPlan?: string;
    trainerName?: string;
    whatsappLink?: string;
    instagramLink?: string;
    globalNote?: string;
    trainerEslogan?: string;
  };
  globalVariables?: GlobalVariable[];
  variableDefinitions?: Record<string, string>;
  trainingDays?: TrainingDay[];
  microcycles?: Microcycle[];
  weekdayMapping?: Record<string, number>;
  trackerConfig?: TrackerConfig;
  trackerRules?: TrackerRule[];
  periodizationConfig?: PeriodizationConfig;
  weeklyTargets?: Record<string, number>;
  /** Set by OnboardingModal. 'simple' = show only humanized message. 'tecnico' = show both. */
  language_mode?: 'simple' | 'tecnico';
  /** Marks plans created during onboarding exploration. */
  is_sandbox?: boolean;
}

export interface Microcycle {
  weekNumber: number;
  isCompleted: boolean;
  trainingDays: TrainingDay[];
}

/**
 * Feedback de un ejercicio individual dentro de una sesión.
 * Se acumula en `weekly_session_feedback` durante la semana y se procesa
 * al completar la última sesión del microciclo (BUG-14 fix).
 */
export type StimulusFeedback = 'none' | 'good' | 'extreme';
export type RecoveryFeedback = 'recovered' | 'just_in_time' | 'sore';

export interface WeeklySessionFeedback {
  ejercicio: string;
  estimulo: StimulusFeedback | 'unreported';
  recuperacion: RecoveryFeedback | 'unreported';
  explicit?: true;
  /** ISO date de la sesión donde se registró este feedback */
  fecha: string;
  /**
   * Grupo muscular principal del ejercicio al momento del log.
   * Permite consolidar el feedback por grupo muscular además de por nombre,
   * resolviendo sesiones con varios grupos (pecho + espalda) donde antes
   * todo se mezclaba sin distinguir qué grupo estaba fatigado.
   */
  grupo_muscular?: string;
}

export interface VolumeChange {
  dayId?: string;
  dayName?: string;
  exerciseId?: string;
  dayIndex: number;
  exerciseIndex: number;
  exerciseName: string;
  fromSets: string;
  fromVariables: Record<string, string | null>;
  variables: Record<string, string>;
  deloadBlockTransition?: 'start' | 'finish';
}

export interface VolumeProposal {
  id: string;
  kind: 'volume' | 'deload';
  reason: string;
  week?: number;
  changes: VolumeChange[];
  fatigueWeek?: number;
}

export interface DeloadReviewResult {
  proposalId: string;
  decision: 'approve' | 'edit' | 'keep';
  reason: string;
}

export interface PeriodizationConfig {
  enabled: boolean;
  objetivo?: 'fuerza' | 'hipertrofia' | 'mantenimiento';
  nivel_atleta?: 'principiante' | 'intermedio' | 'avanzado';
  fecha_evaluacion?: string;
  edad?: number;
  capacidad_recuperacion?: 'alta' | 'media' | 'baja';
  puntos_debiles?: {
    sentadilla?: 'abajo' | 'mitad' | 'arriba';
    banca?: 'pecho' | 'mitad' | 'bloqueo';
    peso_muerto?: 'despegue' | 'rodillas' | 'bloqueo';
  };
  marcas_1rm?: Record<string, number>; // ejercicio_id o nombre -> peso
  semana_actual?: number; // microciclo actual, ej: 1
  total_semanas?: number; // total microciclos en bloque, ej: 4
  mrv_limite_alcanzado?: boolean; // si se disparó descarga
  has_new_updates?: boolean; // indicador de actualización para el UI
  formula_preferida?: 'epley' | 'brzycki' | 'epley_brzycki_avg'; // Formula for load prescription
  redondeo_peso?: number; // Rounding increment in kg (default 2.5)
  /**
   * BUG-14 fix: Acumulador de feedback semanal.
   * El motor NO aplica el ajuste de volumen al completar cada sesión —
   * acumula el feedback aquí y lo procesa al detectar el cierre del microciclo
   * (última sesión de la semana completada). Se resetea al iniciar cada semana nueva.
   */
  weekly_session_feedback?: WeeklySessionFeedback[];
  pending_volume_proposals?: VolumeProposal[];
  last_periodization_operation?: string;
  last_volume_review?: string;
  last_deload_reviews?: DeloadReviewResult[];
  /**
   * Número de sesiones de entrenamiento que tiene el plan por semana.
   * Se calcula desde trainingDays.length al iniciar el bloque y se usa
   * para detectar cuándo se completó la última sesión de la semana.
   */
  sessions_per_week?: number;
  /**
   * Contador de sesiones completadas en la semana actual.
   * Se incrementa con cada sesión loggeada y se resetea al avanzar semana.
   */
  sessions_completed_this_week?: number;
  /**
   * RIR de la semana 1 del bloque.
   * Defaults: principiante=3, intermedio=3, avanzado=4.
   * Determina el punto de partida de la progresión de intensidad.
   * Al hacer deload se resetea a rir_inicial para el siguiente bloque.
   */
  rir_inicial?: number;
  /**
   * Controla cuánto cae el RIR por semana dentro del mesociclo.
   * lenta:     cada 2 semanas (principiante default — protege técnica)
   * normal:    cada semana   (intermedio/avanzado default)
   * agresiva:  cada semana desde rir_inicial=4 (avanzado alta intensidad)
   */
  rir_progresion?: 'lenta' | 'normal' | 'agresiva';
  /**
   * Si true, el motor NO sobreescribe el campo `rir` de cada ejercicio al
   * cerrar semana. El entrenador ha fijado un RIR específico manualmente y
   * ese valor debe respetarse hasta que el flag se desactive.
   * Por defecto false (progresión automática activa).
   */
  rir_override_manual?: boolean;
  /**
   * Avanzados con especialización: lista de grupos musculares en foco.
   * Los ejercicios de estos grupos reciben progresión dinámica completa
   * (series + RIR). El resto recibe volumen de mantenimiento (MV ≈ MEV × 0.4)
   * con series fijas para proteger el SNC y las articulaciones.
   * Si el array está vacío o no definido, todos los grupos se tratan igual.
   * Ejemplo: ['pecho', 'hombros'] — bíceps, espalda, pierna → MV fijo.
   */
  muscle_groups_in_focus?: string[];
  /**
   * Estado incremental por ejercicio para el motor de reglas de sobrecarga
   * (progression_type: 'linear' | 'double').
   * Se actualiza sesión a sesión — igual que marcas_1rm — para no depender
   * de re-consultar el historial completo de sesiones en cada cálculo.
   * Clave: nombre del ejercicio normalizado (lowercase + trim).
   */
  ruleProgressionState?: Record<string, RuleProgressionState>;
  /** Semana (semana_actual del plan) en la que se aplicó por última vez un
   * bloque de descarga temporal (progression_type: 'deload') para cada
   * ejercicio — permite calcular cuántas semanas lleva vigente el bloque y
   * revertirlo solo cuando termina. Clave: nombre del ejercicio normalizado. */
  deloadBlockState?: Record<string, { semanaInicio: number }>;
}

/**
 * Estado incremental de racha por ejercicio, usado por applyRuleBasedProgression
 * (src/lib/ruleBasedProgression.ts) para decidir cuándo subir o bajar peso
 * según tendencias de varias sesiones, sin re-derivar todo el historial.
 */
export interface RuleProgressionState {
  /** Volumen (peso × reps totales) de la última sesión registrada, para comparar tendencia. */
  ultimoVolumen?: number;
  /** Sesiones consecutivas con RIR alto y sin caída de volumen (candidato a subir peso). */
  rirAltoStreak?: number;
  /** Sesiones consecutivas con caída de volumen, sin importar el RIR (candidato a bajar peso por regresión). */
  regresionStreak?: number;
  /** Sesiones consecutivas con RIR muy bajo Y caída de volumen a la vez (candidato a bajar peso por fatiga/sobreentrenamiento). */
  rirBajoRegresionStreak?: number;
  /** Fecha ISO (yyyy-mm-dd) de la última sesión registrada — para 'descanso_excesivo' (días desde la última) y 'deload_sugerido'. */
  ultimaFecha?: string;
  /** Fecha ISO de inicio de la racha de entrenamiento actual sin cortes largos (>14 días) — para 'deload_sugerido'. */
  deloadStreakInicio?: string;
  /** Sesiones consecutivas cumpliendo el objetivo de reps en suficientes series (candidato a subir peso — 'subir_peso_reps_objetivo'). */
  repsObjetivoStreak?: number;
  /** Sesiones consecutivas con crecimiento de volumen por encima del umbral (candidato a sumar reps antes de subir peso — 'subir_reps_antes_peso'). */
  volumenCrecioStreak?: number;
  /** Igual que rirAltoStreak pero para ejercicios de autocarga (peso 0) — candidato a sumar reps en vez de peso ('autocarga_subir_reps'). */
  autocargaRirAltoStreak?: number;
  /** Sesiones consecutivas de autocarga con descanso real alto — candidato a reducir el descanso prescrito ('autocarga_descanso_densidad'). */
  descansoAltoStreak?: number;
}

export interface GlobalVariable {
  id: string;
  label: string;
  type: string;
  defaultValue: string;
}

export interface TrainingDay {
  id: string;
  name: string;
  exercises: Exercise[];
}

export interface Exercise {
  id: string;
  nombre: string;
  nombre_original?: string;
  variables: Record<string, string>;
  video_url?: string;
  image_url?: string;
  gif_url?: string;
  completed?: boolean;
  description?: string;
  grupo_muscular?: string;
  progression_notes?: string;
  volume_adjustment_note?: string;
  progression_type?: 'linear' | 'double' | 'undulating' | 'deload';
  progression_params?: Record<string, any>;
  block_id?: string;         // UUID del bloque de Bi-serie / Tri-serie / Circuito
  block_rest?: number;       // Descanso de fin de ronda en segundos (ej. 90)
  transition_rest?: number;  // Transición entre ejercicios del bloque en segundos (ej. 10)
}

export interface TrackerConfig {
  minSesiones?: number;
  ventana?: number;
  diasDescansoExcesivo?: number;
  diasOptimo?: number;
  sesionesRegresionAlerta?: number;
  sesionesEstancamiento?: number;
}

export interface TrackerRule {
  id: string;
  title: string;
  msg: string;
  enabled: boolean;
}

/** Nueva interfaz para reglas de sobrecarga progresiva */
export interface Rule {
  id: string;
  tipo: 'subir' | 'bajar' | 'mantener' | 'info' | 'descanso' | 'cambio';
  activa: boolean;
  titulo: string;
  mensaje: string;
  rir_umbral?: number;
  sesiones_consecutivas?: number;
  incremento_porciento?: number;
  incremento_minimo_kg?: number;
  reps_por_ejercicio?: Record<string, number>;
  series_minimas_pct?: number;
  umbral_crecimiento_vol?: number;
  umbral_estabilidad?: number;
  rir_umbral_bajo?: number;
  reduccion_porciento?: number;
  umbral_descanso_alto?: number;
  sesiones_sin_mejora_peso_reps?: number;
  sesiones_racha?: number;
  semanas_consecutivas?: number;
}

export interface DiaPlan {
  id: string; // uuid
  plan_id: string; // uuid
  nombre: string;
  orden: number;
  weekday_mapping: Record<string, number>;
  created_at?: string;
}

export interface EjercicioPlan {
  id: string; // uuid
  dia_id: string; // uuid
  nombre: string;
  variables: Record<string, any>;
  video_url?: string | null;
  image_url?: string | null;
  gif_url?: string | null;
  orden: number;
  created_at?: string;
}

export interface ExpressBlockAudit {
  block_id: string;
  exercise_names: string[];
}

export interface SesionHistorial {
  id: string; // uuid (o string temporal local en offline)
  cliente_id: string;
  fecha: string; // YYYY-MM-DD
  notas_generales?: string | null;
  created_at?: string;
  express_mode?: boolean;              // true si el atleta usó Modo Express en esta sesión
  express_blocks?: ExpressBlockAudit[]; // detalle auditable de los agrupamientos ad-hoc
}

export interface SesionEjercicio {
  id: string; // uuid
  sesion_id: string; // uuid
  nombre_ejercicio: string;
  grupo_muscular?: string | null;
  series_reps: number[]; // Array de repeticiones de las series completadas
  peso: number | null;
  rpe_rir: number | null;
  descanso: number;
  volumen: number | null;
  rm_estimado: number | null;
  created_at?: string;
}

// Interfaz para la sesión en el estado local de la app
export interface LocalSesion {
  operation_id?: string; // Stable client key, retained across retries and server acknowledgement.
  periodization?: { planId?: string; guided: boolean };
  id: string | number; // UUID en DB, número autoincrementable en offline temporal
  fecha: string;
  notas_sesion: string;
  ejercicios: LocalSesionEjercicio[];
  express_mode?: boolean;
  express_blocks?: ExpressBlockAudit[];
}

export interface LocalSesionEjercicio {
  id_ej: string | number; // UUID en DB, número autoincrementable en offline
  nombre: string;
  grupo: string;
  peso: number | null;
  repsArray: number[];
  rpe: number | null;
  descanso: number;
  descansoReal?: number;
  fecha?: string;
  notas_ej?: string;
  feedback_estimulo?: StimulusFeedback;
  feedback_recuperacion?: RecoveryFeedback;
}

export interface EjercicioGlobal {
  id: string;
  nombre: string;
  grupo_muscular: string;
  categoria?: 'musculacion' | 'funcional' | 'calistenia' | 'movilidad';
  subcategoria_funcional?: 'metabolico' | 'potencia' | 'fullbody' | 'core' | null;
  tipo_metrica?: 'peso_reps' | 'tiempo' | 'reps_tiempo' | 'distancia_peso';
  musculos_secundarios?: string[];
  imagen_url?: string | null;
  descripcion?: string | null;
  video_url?: string | null;
  gif_url?: string | null;
  created_at?: string;
}

export interface Logro {
  id: string;
  cliente_id: string;
  tipo: 'racha' | 'insignia' | 'logro' | 'pr';
  titulo: string;
  descripcion?: string | null;
  valor: number;
  fecha: string;
  datos?: Record<string, unknown>;
}

export interface SugerenciaPreWorkout {
  ejercicio: string;
  tipo: 'peso' | 'reps' | 'descanso' | 'general';
  titulo: string;
  mensaje: string;
  valor_actual: number;
  valor_sugerido: number;
  unidad: string;
}

export interface Suscripcion {
  id: string;
  cliente_id: string;
  tipo: 'free' | 'premium';
  estado: 'activa' | 'cancelada' | 'expirada';
  fecha_inicio?: string;
  fecha_expiracion?: string | null;
  created_at?: string;
}

export interface PlieguesCutaneos {
  triceps?: number;
  subescapular?: number;
  suprailiaco?: number;
  supraespinal?: number;
  abdominal?: number;
  muslo?: number;
  pantorrilla?: number;
  antebrazo?: number;
}

export interface PerimetrosCorporales {
  brazo?: number;
  brazo_contraido?: number;
  torax?: number;
  cintura?: number;
  cadera?: number;
  muslo?: number;
  pantorrilla?: number;
  cefalico?: number;
}

export interface DiametrosOseos {
  codo?: number;
  rodilla?: number;
  biiliocrestal?: number;
  biliocrestal?: number;
  biacromial?: number;
  muneca_biestiloidea?: number;
  anteroposterior?: number;
  transversal?: number;
}

export interface SomatotipoResult {
  endo: number;
  meso: number;
  ecto: number;
  x: number;
  y: number;
}

export interface MacroDistribution {
  gPerKg: number;
  grams: number;
  calories: number;
  percentage: number;
}

export interface ValoracionAntropometrica {
  id?: string;
  cliente_id: string;
  entrenador_id?: string | null;
  fecha: string;
  edad: number;
  peso: number;
  estatura: number;
  estatura_sentado?: number | null;
  metodo: 'Yuhasz' | 'Faulkner' | 'ISAK';
  genero?: 'masculino' | 'femenino';
  objetivo?: string | null;
  frecuencia_entreno?: string | null;

  pliegues?: PlieguesCutaneos;
  perimetros?: PerimetrosCorporales;
  diametros?: DiametrosOseos;

  imc?: number;
  clasificacion_imc?: string;
  pct_grasa?: number;
  clasificacion_grasa?: string;
  kg_grasa?: number;
  pct_musculo?: number;
  clasificacion_musculo?: string;
  kg_musculo?: number;
  pct_oseo?: number;
  kg_oseo?: number;
  pct_residual?: number;
  kg_residual?: number;
  ratio_musculo_grasa?: number;
  agua_recomendada_l?: string;

  somatotipo?: SomatotipoResult;

  bmr?: number;
  tdee?: number;
  target_calorias?: number;
  ajuste_calorico_pct?: number;

  macros?: {
    proteina: MacroDistribution;
    grasa: MacroDistribution;
    carbohidratos: MacroDistribution;
  };

  notas?: string | null;
  created_at?: string;
}

export interface TrainerTemplate {
  id: string; // uuid
  trainer_id: string; // uuid del entrenador
  nombre: string;
  descripcion?: string | null;
  objetivo: 'hipertrofia' | 'fuerza' | 'perdida_grasa' | 'mantenimiento' | 'salud';
  nivel_atleta: 'principiante' | 'intermedio' | 'avanzado';
  dias_semana: number;
  plan_data: {
    trainingDays: TrainingDay[];
    weeklyTargets?: Record<string, number>;
    globalVariables?: GlobalVariable[];
    periodizationConfig?: Partial<PeriodizationConfig>;
  };
  created_at?: string;
  updated_at?: string;
}

