import { createPlanVariables, PLAN_VARIABLE_DEFINITIONS, updatePlanDay } from '../../lib/planEditing';
import { PlannerRMCalculator } from './PlannerRMCalculator';
import { PlanCoverEditor } from './PlanCoverEditor';
import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabaseClient';
import { useSupabase } from '../../context/SupabaseContext';
import { useConfirm } from '../../context/ConfirmDialogContext';
import { Profile, PlanData, TrainingDay, Exercise, GlobalVariable, EjercicioGlobal, PeriodizationConfig } from '../../types/database.types';
import Toast from '../common/Toast';
import { InfoTooltip } from '../common/InfoTooltip';
import { getPrescribedLoadDetailed, mapExerciseToLiftKey, recalculatePlanWeights as recalculatePlanWeightsEngine } from '../../lib/periodizationEngine';
import { PeriodizationHelpModal } from '../common/PeriodizationHelpModal';
import { VolumeThresholdsTable } from './VolumeThresholdsTable';
import { VolumeDistributorWizard } from './VolumeDistributorWizard';
import { GuidedPlanSetup, GuidedPlanParams } from './GuidedPlanSetup';
import { ProtocolSelectorModal } from './ProtocolSelectorModal';
import { SaveTemplateModal } from './SaveTemplateModal';
import { getProtocolsForContext } from '../../lib/protocols';
import { VolumeTracker } from './VolumeTracker';
import { PeriodizationPanel } from './PeriodizationPanel';
import { SmartBlockBuilderModal, ProgModalState, ExerciseHistoryEntry } from './SmartBlockBuilderModal';
import { getDefaultParamsForTemplate } from '../../lib/progressionTemplates';
import { GeneratedSession } from '../../lib/sessionDistributor';
import { mergeSkeletonIntoExistingPlan, mergeProtocolIntoExistingPlan } from '../../lib/planMerger';
import { ungroupBlock, updateBlockSettings, linkExercisesWithReorder } from '../../lib/exerciseBlockUtils';
import { PlanDaysEditor } from './plan-editor/PlanDaysEditor';
import { normalizeMuscleGroup } from './plan-editor/planEditorFormatting';
export const PlanPlanner: React.FC = () => {
  const { clienteId } = useParams<{ clienteId: string }>();
  const navigate = useNavigate();
  const { profile } = useSupabase();
  const confirm = useConfirm();

  // Estados de datos
  const [clientProfile, setClientProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [existingPlanId, setExistingPlanId] = useState<string | null>(null);

  // Estados de interfaz y navegación
  const [variablesOpen, setVariablesOpen] = useState<boolean>(false);
  const [showExitConfirm, setShowExitConfirm] = useState<boolean>(false);
  const [showTourSaveReminder, setShowTourSaveReminder] = useState<boolean>(false);
  const [show1RMCalculator, setShow1RMCalculator] = useState<boolean>(false);

  /**
   * languageMode — controla qué tan técnico es el lenguaje de las alertas inline.
   *   'simple'  → solo headline + acción (entrenadores metodología intuitiva/experiencia)
   *   'tecnico' → headline + acción + dato técnico (entrenadores científicos)
   * Se lee desde datos_plan.language_mode al cargar el plan.
   * Default: 'tecnico' para no ocultar info a entrenadores sin onboarding.
   */
  const [languageMode, setLanguageMode] = useState<'simple' | 'tecnico'>('tecnico');

  // ── Guided mode — primer plan ──────────────────────────────────────────────
  const isFirstPlan = profile?.id ? !localStorage.getItem(`evolution_guided_plan_v1_${profile.id}`) : false;
  const [showGuidedSetup, setShowGuidedSetup]   = useState<boolean>(false);
  const [showTourTip,     setShowTourTip]        = useState<number>(0); // 0=off, 1-3=step
  const [tourComplete,    setTourComplete]        = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<number>(0);

  // Estados del Plan (editables)
  const [portada, setPortada] = useState<any>({
    userName: '',
    userGoal: '',
    startDate: new Date().toISOString().split('T')[0],
    planVigenciaPlan: '28',
    trainerName: '',
    whatsappLink: '',
    instagramLink: '',
    globalNote: 'Recuerda calentar 10 min antes. Respeta el RIR y tempo indicado. Hidrátate bien.'
  });
  const [globalVariables, setGlobalVariables] = useState<GlobalVariable[]>([]);
  const [variableDefinitions, setVariableDefinitions] = useState<Record<string, string>>({});
  const [weekdayMapping, setWeekdayMapping] = useState<Record<string, number>>({});
  const [trainingDays, setTrainingDays] = useState<TrainingDay[]>([]);
  const [microcycles, setMicrocycles] = useState<any[]>([]);
  const [trackerConfig, setTrackerConfig] = useState<any>({});
  const [trackerRules, setTrackerRules] = useState<any[]>([]);
  const [periodizationConfig, setPeriodizationConfig] = useState<PeriodizationConfig | undefined>(undefined);
  const [weeklyTargets, setWeeklyTargets] = useState<Record<string, number>>({});

  // Recalcular pesos sugeridos según marcas 1RM y configuración de periodización
  const recalculatePlanWeights = (
    days: TrainingDay[],
    marcas: Record<string, number>,
    formulaOverride?: 'epley' | 'brzycki' | 'epley_brzycki_avg',
    roundingOverride?: number
  ): TrainingDay[] => {
    const formula = formulaOverride || periodizationConfig?.formula_preferida || 'epley';
    const rounding = roundingOverride ?? periodizationConfig?.redondeo_peso ?? 2.5;

    return recalculatePlanWeightsEngine(days, marcas, formula, rounding);
  };

  // Historial de ejercicios para permitir revertir cambios de automatización
  const [exerciseHistory, setExerciseHistory] = useState<Record<string, ExerciseHistoryEntry>>({});

  // Control del modal de automatización personalizada (Smart Block Builder)
  // El estado abierto/cerrado vive aquí porque se setea desde el dropdown
  // "⚙️ Progresión" de cada ejercicio (handleOpenProgression más abajo);
  // el modal en sí fue extraído a SmartBlockBuilderModal.tsx.
  const [progModal, setProgModal] = useState<ProgModalState | null>(null);

  // Periodization help modal state
  const [isHelpModalOpen, setIsHelpModalOpen] = useState(false);
  const [thresholdsTableOpen, setThresholdsTableOpen] = useState(false);
  const [distributorWizardOpen, setDistributorWizardOpen] = useState(false);

  // Generar ID aleatorio
  const generateId = (): string => Math.random().toString(36).substring(2, 11);

  const handleApplyDistribution = async (sessions: GeneratedSession[], targets: Record<string, number>) => {
    // Si se pasa un arreglo vacío (como en el modo Fuerza), solo actualizamos targets
    if (sessions.length === 0) {
      setWeeklyTargets(targets);
      setDistributorWizardOpen(false);
      return;
    }

    // Verificar si ya existen ejercicios reales cargados en el plan
    const hasExercises = trainingDays.some(day => day.exercises && day.exercises.some(ex => ex.nombre_original && ex.nombre_original !== '' && !ex.nombre.startsWith('[ ESPACIO PARA:')));

    let newDays: TrainingDay[];

    if (hasExercises) {
      // Fusionar inteligentemente manteniendo los ejercicios y multimedia previamente seleccionados
      newDays = mergeSkeletonIntoExistingPlan(sessions, trainingDays, globalVariables);
      showToast('Esqueleto de distribución fusionado con tus ejercicios actuales. ⚡', 'success');
    } else {
      // Si no hay ejercicios, generar el esqueleto limpio con placeholders
      newDays = sessions.map(session => {
        return {
          id: `day_${generateId()}`,
          name: session.label,
          exercises: session.muscleTargets.map((target: any) => {
            const exVariables = { ...Object.fromEntries(globalVariables.map(gv => [gv.id, gv.defaultValue || ''])) };
            exVariables['series de trabajo'] = String(target.plannedSets);

            return {
              id: generateId(),
              nombre: `[ ESPACIO PARA: ${target.muscleGroup.toUpperCase()} ]`,
              nombre_original: '',
              grupo_muscular: target.muscleGroup,
              variables: exVariables,
              video_url: '',
              image_url: '',
              gif_url: ''
            } as Exercise;
          })
        };
      });
      showToast('Esqueleto de distribución generado correctamente. ⚡', 'success');
    }

    setTrainingDays(newDays);
    setWeeklyTargets(targets);
    setDistributorWizardOpen(false);
  };

  // Capitalizar texto respetando acentos en español (ej. "Extensión de rodilla")
  const capitalizarEspanol = (str: string): string => {
    if (!str) return '';
    const conectores = ['de', 'con', 'en', 'para', 'la', 'el', 'un', 'una', 'del', 'al', 'y', 'a'];
    return str
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .map((word, index) => {
        if (!word) return '';
        if (index > 0 && conectores.includes(word)) {
          return word;
        }
        return word.charAt(0).toUpperCase() + word.slice(1);
      })
      .join(' ');
  };

  // Estado: catalogo global de ejercicios (Supabase)
  const [globalCatalog, setGlobalCatalog] = useState<EjercicioGlobal[]>([]);
  const [globalCatalogNames, setGlobalCatalogNames] = useState<string[]>([]);
  
  const [protocolModalOpen, setProtocolModalOpen] = useState(false);
  const [saveTemplateModalOpen, setSaveTemplateModalOpen] = useState(false);

  // ── Handler del guided setup ───────────────────────────────────────────────
  const handleGuidedComplete = (params: GuidedPlanParams) => {
    if (profile?.id) {
      localStorage.setItem(`evolution_guided_plan_v1_${profile.id}`, 'true');
    }
    setShowGuidedSetup(false);

    // 0. Calibrar lenguaje según nivel — proxy de familiaridad técnica
    //    principiante → simple (sin datos técnicos en alertas)
    //    intermedio/avanzado → técnico (con datos técnicos)
    setLanguageMode(params.nivel === 'principiante' ? 'simple' : 'tecnico');

    // 1. Configurar periodización con los parámetros elegidos
    setPeriodizationConfig(prev => ({
      ...prev,
      enabled:                      true,
      objetivo:                     params.objetivo,
      total_semanas:                params.semanas,
      semana_actual:                1,
      nivel_atleta:                 params.nivel,
      rir_inicial:                  params.nivel === 'avanzado' ? 4 : 3,
      rir_progresion:               params.nivel === 'principiante' ? 'lenta' : 'normal',
      // FIX: sessions_per_week se setea desde params.dias al crear el plan,
      // no desde trainingDays.length en runtime. Evita desincronización si el
      // entrenador modifica los días del plan después de crearlo.
      sessions_per_week:            params.dias,
      sessions_completed_this_week: 0,
      weekly_session_feedback:      [],
    }));

    // 2. Buscar el protocolo más adecuado para objetivo + nivel
    const protocols = getProtocolsForContext(params.objetivo, params.nivel);
    const best      = protocols.find(p => p.daysPerWeek === params.dias) || protocols[0];

    if (best) {
      const newDays: TrainingDay[] = best.days.map((day, idx) => ({
        id:        `day_${idx + 1}`,
        dayNumber: idx + 1,
        name:      day.label,
        exercises: day.exercises.map(ex => ({
          id:              crypto.randomUUID(),
          nombre:          ex.name,
          nombre_original: ex.name,
          grupo_muscular:  ex.muscle,
          variables: {
            'series de trabajo': ex.sets,
            'repeticiones':      ex.reps,
            'rir':               ex.rir,
            'descanso':          ex.rest,
          },
        })),
      }));
      setTrainingDays(newDays);
    }

    // 3. Activar tour si el entrenador lo pidió
    if (params.wantsTour) {
      setTimeout(() => setShowTourTip(1), 500);
    }
  };

  // ── Trigger del guided setup al cargar si es primer plan ──────────────────
  useEffect(() => {
    if (isFirstPlan && !loading) {
      setShowGuidedSetup(true);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  // Cargar catalogo global de ejercicios una sola vez
  useEffect(() => {
    const fetchGlobalCatalog = async () => {
      try {
        const { data, error } = await supabase
          .from('ejercicios_globales')
          .select('id, nombre, grupo_muscular, imagen_url, video_url, descripcion, gif_url, categoria, subcategoria_funcional, tipo_metrica, musculos_secundarios')
          .order('nombre');
        if (!error && data) {
          const normalized = (data as any[]).map((e: any) => ({
            ...e,
            grupo_muscular: normalizeMuscleGroup(e.grupo_muscular)
          }));
          setGlobalCatalog(normalized as EjercicioGlobal[]);
          setGlobalCatalogNames(normalized.map((e: any) => capitalizarEspanol(e.nombre)));
        }
      } catch (e) {
        console.warn('No se pudo cargar el catalogo global de ejercicios:', e);
      }
    };
    fetchGlobalCatalog();
  }, []);

  // Opciones de autocompletado recopiladas del plan actual, localStorage y catalogo global
  const computedExerciseOptions = useMemo(() => {
    try {
      const setNames = new Set<string>();
      
      // 1. Catalogo global de ejercicios (Supabase)
      globalCatalogNames.forEach(name => setNames.add(name));

      // 2. Dias del plan actual
      if (Array.isArray(trainingDays)) {
        trainingDays.forEach(day => {
          if (day && Array.isArray(day.exercises)) {
            day.exercises.forEach(ex => {
              if (ex && typeof ex.nombre === 'string' && ex.nombre.trim()) {
                const pretty = capitalizarEspanol(ex.nombre);
                if (pretty) setNames.add(pretty);
              }
            });
          }
        });
      }
      
      // 3. Biblioteca local en localStorage (aislada por entrenador)
      const trainerId = profile?.id || 'default';
      const libraryStr = localStorage.getItem(`evolution_exercise_library_${trainerId}`);
      if (libraryStr) {
        const library = JSON.parse(libraryStr);
        Object.keys(library).forEach(name => {
          if (name && typeof name === 'string') {
            const pretty = capitalizarEspanol(name);
            if (pretty) setNames.add(pretty);
          }
        });
      }
      
      return Array.from(setNames).sort();
    } catch (e) {
      console.error('Error al generar opciones de autocompletado:', e);
      return [];
    }
  }, [trainingDays, globalCatalogNames, profile?.id]);

  // Estados de variables temporales para agregar
  const [newVarLabel, setNewVarLabel] = useState<string>('');
  const [newVarDef, setNewVarDef] = useState<string>('');

  // Estados de Toast
  const [toastState, setToastState] = useState<{ visible: boolean; message: string; type: 'success' | 'error' | 'info' }>({
    visible: false,
    message: '',
    type: 'success',
  });

  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'success') => {
    setToastState({ visible: true, message, type });
    setTimeout(() => {
      setToastState((prev) => ({ ...prev, visible: false }));
    }, 3000);
  };

  // Inicializar plan limpio por defecto
  const resetToDefaultPlan = (profileData?: Profile) => {
    const initialExercises = (count: number): Exercise[] => {
      const arr: Exercise[] = [];
      for (let i = 0; i < count; i++) {
        arr.push({
          id: generateId(),
          nombre: '',
          nombre_original: '',
          variables: {},
          video_url: '',
          image_url: '',
          gif_url: ''
        });
      }
      return arr;
    };

    setGlobalVariables(createPlanVariables('coach'));
    setVariableDefinitions({ ...PLAN_VARIABLE_DEFINITIONS });
    setWeekdayMapping({ '0': -1, '1': -1, '2': -1, '3': -1, '4': -1, '5': -1, '6': -1 });
    setTrainingDays([
      { id: "day_1", name: "Día 1 - Pecho y Tríceps", exercises: initialExercises(3) },
      { id: "day_2", name: "Día 2 - Espalda y Bíceps", exercises: initialExercises(3) },
      { id: "day_3", name: "Día 3 - Cuádriceps e Isquiosurales", exercises: initialExercises(3) },
      { id: "day_4", name: "Día 4 - Hombros y Abdominales", exercises: initialExercises(3) },
      { id: "day_5", name: "Día 5 - Full Body / Cardio", exercises: initialExercises(3) }
    ]);
    setTrackerConfig({
      minSesiones: 4,
      ventana: 6,
      diasDescansoExcesivo: 7,
      diasOptimo: 3,
      sesionesRegresionAlerta: 3,
      semanasEstancamiento: 3
    });
    setTrackerRules([]);
    setPeriodizationConfig({
      enabled: false,
      objetivo: 'hipertrofia',
      semana_actual: 1,
      total_semanas: 4,
      mrv_limite_alcanzado: false,
      marcas_1rm: {},
      puntos_debiles: {
        sentadilla: 'abajo',
        banca: 'pecho',
        peso_muerto: 'despegue'
      }
    });

    if (profileData) {
      setPortada({
        userName: profileData.nombre || '',
        userGoal: profileData.objetivo || '',
        startDate: profileData.fecha_inicio || new Date().toISOString().split('T')[0],
        planVigenciaPlan: String(profileData.vigencia_dias || '28'),
        trainerName: profile?.nombre || '',
        whatsappLink: '',
        instagramLink: '',
        globalNote: 'Recuerda calentar 10 min antes. Respeta el RIR y tempo indicado. Hidrátate bien.'
      });
    }
  };

  // Cargar datos del cliente y plan
  useEffect(() => {
    const loadData = async () => {
      if (!clienteId) return;
      setLoading(true);

      try {
        // La sincronización de biblioteca de ejercicios (autocompletado local)
        // no bloquea el render del plan — se dispara en paralelo sin esperarla.
        const trainerId = profile?.id;
        if (trainerId) {
          (async () => {
            try {
              const { data: plansData } = await supabase
                .from('planes')
                .select('datos_plan')
                .eq('creador_id', trainerId);

              if (plansData) {
                const libraryKey = `evolution_exercise_library_${trainerId}`;
                const library = JSON.parse(localStorage.getItem(libraryKey) || '{}');
                let updated = false;

                plansData.forEach(p => {
                  const dp = p.datos_plan as any;
                  if (dp && Array.isArray(dp.trainingDays)) {
                    dp.trainingDays.forEach((day: any) => {
                      if (day && Array.isArray(day.exercises)) {
                        day.exercises.forEach((ex: any) => {
                          if (ex && ex.nombre) {
                            const nameClean = ex.nombre.trim().toLowerCase();
                            const imageVal = ex.image_url || ex.imageData || '';
                            const gifVal = ex.gif_url || ex.gifData || '';
                            const videoVal = ex.video_url || ex.videoUrl || '';
                            const descVal = ex.description || '';
                            const origVal = ex.nombre_original || '';
                            const gmVal = normalizeMuscleGroup(ex.grupo_muscular || '');

                            if (nameClean && (imageVal || gifVal || videoVal || descVal || origVal || gmVal)) {
                              if (
                                !library[nameClean] ||
                                (imageVal && library[nameClean].imageData !== imageVal) ||
                                (gifVal && library[nameClean].gifData !== gifVal) ||
                                (videoVal && library[nameClean].videoUrl !== videoVal) ||
                                (descVal && library[nameClean].description !== descVal) ||
                                (origVal && library[nameClean].nombreOriginal !== origVal) ||
                                (gmVal && library[nameClean].grupoMuscular !== gmVal)
                              ) {
                                library[nameClean] = {
                                  imageData: imageVal || library[nameClean]?.imageData || '',
                                  gifData: gifVal || library[nameClean]?.gifData || '',
                                  videoUrl: videoVal || library[nameClean]?.videoUrl || '',
                                  description: descVal || library[nameClean]?.description || '',
                                  nombreOriginal: origVal || library[nameClean]?.nombreOriginal || '',
                                  grupoMuscular: gmVal || library[nameClean]?.grupoMuscular || ''
                                };
                                updated = true;
                              }
                            }
                          }
                        });
                      }
                    });
                  }
                });

                if (updated) {
                  localStorage.setItem(libraryKey, JSON.stringify(library));
                  console.log(`✨ [Biblioteca de Ejercicios] Biblioteca local del entrenador ${trainerId} sincronizada desde Supabase:`, library);
                }
              }
            } catch (e) {
              console.error('Error al sincronizar biblioteca de ejercicios desde Supabase:', e);
            }
          })();
        }

        // 1 y 2: perfil del cliente y plan activo son independientes entre sí
        // (ninguno depende del resultado del otro) — antes se esperaban en
        // serie, ahora van en paralelo.
        const [profResult, planResult] = await Promise.all([
          supabase.from('profiles').select('*').eq('id', clienteId).single(),
          supabase.from('planes').select('*').eq('cliente_id', clienteId).eq('activo', true).order('created_at', { ascending: false }).limit(1)
        ]);

        const { data: profData, error: profError } = profResult;
        if (profError) throw profError;
        setClientProfile(profData as Profile);

        const { data: planDataList, error: planError } = planResult;
        if (planError) throw planError;

        const planData = planDataList && planDataList.length > 0 ? planDataList[0] : null;

        if (planData && planData.datos_plan) {
          setExistingPlanId(planData.id);
          const p = planData.datos_plan as PlanData;

          // Leer language_mode guardado por el onboarding
          if ((p as any).language_mode === 'simple' || (p as any).language_mode === 'tecnico') {
            setLanguageMode((p as any).language_mode);
          }
          if (p.globalVariables && Array.isArray(p.globalVariables) && p.globalVariables.length > 0) {
            setGlobalVariables(p.globalVariables);
          } else {
            setGlobalVariables(createPlanVariables('coach'));
          }
          if (p.weeklyTargets) setWeeklyTargets(p.weeklyTargets);
          setVariableDefinitions({
            ...PLAN_VARIABLE_DEFINITIONS,
            ...(p.variableDefinitions || {})
          });
          
          if (p.trainingDays) {
            const normalizedDays = p.trainingDays.map(day => {
              const exercises: Exercise[] = (day.exercises || []).map((ex: Exercise & { name?: string; videoUrl?: string; imageData?: string; gifData?: string }) => ({
                ...ex,
                id: ex.id || 'ex_' + Math.random().toString(36).substring(2, 11),
                nombre: ex.nombre !== undefined ? ex.nombre : (ex.name !== undefined ? ex.name : ''),
                nombre_original: ex.nombre_original || '',
                variables: ex.variables || {},
                video_url: ex.video_url !== undefined ? ex.video_url : (ex.videoUrl !== undefined ? ex.videoUrl : ''),
                image_url: ex.image_url !== undefined ? ex.image_url : (ex.imageData !== undefined ? ex.imageData : ''),
                gif_url: ex.gif_url !== undefined ? ex.gif_url : (ex.gifData !== undefined ? ex.gifData : ''),
                description: ex.description || '',
                grupo_muscular: normalizeMuscleGroup(ex.grupo_muscular || ''),
                progression_notes: ex.progression_notes || '',
                progression_type: ex.progression_type,
                progression_params: ex.progression_params
              }));

              const currentExCount = exercises.length;
              if (currentExCount < 3) {
                const needed = 3 - currentExCount;
                for (let i = 0; i < needed; i++) {
                  exercises.push({
                    id: generateId(),
                    nombre: '',
                    nombre_original: '',
                    variables: {},
                    video_url: '',
                    image_url: '',
                    gif_url: '',
                    description: '',
                    grupo_muscular: '',
                    progression_notes: '',
                    progression_type: undefined,
                    progression_params: undefined
                  });
                }
              }
              return {
                ...day,
                // FIX: planes antiguos pueden no tener `id` en el día (solo lo
                // tenían los ejercicios). Sin id, los selects que iteran
                // trainingDays (ej. el mapeo de días de la semana) usan
                // key={day.id}=undefined para todos los días, lo cual genera
                // el warning de React "each child needs a unique key" y puede
                // causar reconciliación incorrecta entre renders.
                id: day.id || `day_${generateId()}`,
                exercises
              };
            });
            setTrainingDays(normalizedDays);
          }
          
          if (p.weekdayMapping) setWeekdayMapping(p.weekdayMapping);
          if (p.microcycles) setMicrocycles(p.microcycles);
          if (p.trackerConfig) setTrackerConfig(p.trackerConfig);
          if (p.trackerRules) setTrackerRules(p.trackerRules || []);
          if (p.portada) setPortada(p.portada);
          if (p.periodizationConfig) {
            const config = p.periodizationConfig;
            if (!config.marcas_1rm || Object.keys(config.marcas_1rm).length === 0) {
              config.marcas_1rm = {
                'sentadilla': 100,
                'sentadilla con barra': 100,
                'press de banca': 80,
                'press de banca con barra': 80,
                'peso muerto': 120,
                'peso muerto con barra': 120,
                'press militar': 50,
                'press militar con barra': 50,
                'prensa': 200,
                'remo con barra': 70
              };
            }
            // Asegurar redondeo_peso y formula por defecto si faltan
            if (!config.formula_preferida) config.formula_preferida = 'epley';
            if (config.redondeo_peso === undefined) config.redondeo_peso = 2.5;

            setPeriodizationConfig(config);
          } else {
            setPeriodizationConfig({
              enabled: false,
              objetivo: 'hipertrofia',
              semana_actual: 1,
              total_semanas: 4,
              mrv_limite_alcanzado: false,
              marcas_1rm: {
                'sentadilla': 100,
                'sentadilla con barra': 100,
                'press de banca': 80,
                'press de banca con barra': 80,
                'peso muerto': 120,
                'peso muerto con barra': 120,
                'press militar': 50,
                'press militar con barra': 50,
                'prensa': 200,
                'remo con barra': 70
              },
              puntos_debiles: { sentadilla: 'abajo', banca: 'pecho', peso_muerto: 'despegue' },
              formula_preferida: 'epley',
              redondeo_peso: 2.5
            });
          }
          showToast('¡Plan activo cargado correctamente!', 'success');
        } else {
          resetToDefaultPlan(profData as Profile);
          showToast('Creando plan nuevo por defecto.', 'info');
        }
      } catch (err: any) {
        console.error('Error al cargar planificador:', err);
        showToast('Error al cargar: ' + err.message, 'error');
      } finally {
        setLoading(false);
      }
    };

    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [clienteId, profile?.id, profile?.nombre]);

  // Manejar cambios en portada
  const handlePortadaChange = (field: string, val: string) => {
    setPortada((prev: any) => ({ ...prev, [field]: val }));
  };

  // Mapear días de la semana
  const handleWeekdayMap = (dayOfWeek: string, dayIndex: number) => {
    setWeekdayMapping((prev) => ({ ...prev, [dayOfWeek]: dayIndex }));
  };

  // Variables globales
  const handleAddGlobalVar = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newVarLabel.trim()) return;

    const varId = newVarLabel.toLowerCase().trim();
    if (globalVariables.some(v => v.id === varId)) {
      alert('La variable ya existe.');
      return;
    }

    const newVar: GlobalVariable = {
      id: varId,
      label: newVarLabel.toUpperCase().trim(),
      type: 'text',
      defaultValue: ''
    };

    setGlobalVariables(prev => [...prev, newVar]);
    if (newVarDef.trim()) {
      setVariableDefinitions(prev => ({ ...prev, [varId]: newVarDef.trim() }));
    }

    setNewVarLabel('');
    setNewVarDef('');
    showToast('Variable global añadida.', 'success');
  };

  const handleRemoveGlobalVar = async (id: string) => {
    if (await confirm('¿Eliminar esta variable global del plan? Se quitará de todos los ejercicios.', { title: 'Eliminar variable global', confirmText: 'Eliminar', danger: true })) {
      setGlobalVariables(prev => prev.filter(v => v.id !== id));
      setVariableDefinitions(prev => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
    }
  };

  // Días de entrenamiento
  const handleAddDay = () => {
    const nextIdx = trainingDays.length + 1;
    const newDay: TrainingDay = {
      id: `day_${generateId()}`,
      name: `Día ${nextIdx} - Nuevo Día`,
      exercises: [
        { id: generateId(), nombre: '', nombre_original: '', variables: {} }
      ]
    };
    setTrainingDays(prev => {
      const next = [...prev, newDay];
      setActiveTab(next.length - 1);
      return next;
    });
  };

  const handleRemoveDay = async (dayId: string) => {
    if (await confirm('¿Seguro que deseas eliminar este día completo de entrenamiento?', { title: 'Eliminar día', confirmText: 'Eliminar', danger: true })) {
      setTrainingDays(prev => {
        const next = prev.filter(d => d.id !== dayId);
        if (activeTab >= next.length) {
          setActiveTab(Math.max(0, next.length - 1));
        }
        return next;
      });
    }
  };

  const handleDayNameChange = (dayId: string, newName: string) => {
    setTrainingDays(prev => updatePlanDay(prev, dayId, day => ({ ...day, name: newName })));
  };

  // Ejercicios
  const handleAddExercise = (dayId: string) => {
    setTrainingDays(prev => updatePlanDay(prev, dayId, day => ({
      ...day,
      exercises: [...day.exercises, { id: generateId(), nombre: '', nombre_original: '', variables: {} }],
    })));
  };

  const handleRemoveExercise = (dayId: string, exId: string) => {
    setTrainingDays(prev => updatePlanDay(prev, dayId, day => ({
      ...day,
      exercises: day.exercises.filter(exercise => exercise.id !== exId),
    })));
  };

  // Bi-series y circuitos

  const handleLinkExercisesWithReorderInPlanner = (dayId: string, anchorExId: string, targetExId: string) => {
    const day = trainingDays.find(item => item.id === dayId);
    if (!day) return false;
    const result = linkExercisesWithReorder(day.exercises, anchorExId, targetExId);
    if (result.exercises === day.exercises) return false;
    setTrainingDays(prev => updatePlanDay(prev, dayId, day => ({ ...day, exercises: result.exercises })));
    showToast(`${result.anchorName} y ${result.targetName} están vinculados. Guarda el plan para publicar el cambio.`, 'success');
    return true;
  };

  const handleUngroupBlockInPlanner = (dayId: string, blockId: string) => {
    setTrainingDays(prev => updatePlanDay(prev, dayId, day => ({
      ...day,
      exercises: ungroupBlock(day.exercises, blockId),
    })));
    showToast('Bloque desvinculado a series estándar.', 'info');
  };

  const handleUpdateBlockSettingsInPlanner = (dayId: string, blockId: string, updates: { block_rest?: number; transition_rest?: number }) => {
    setTrainingDays(prev => updatePlanDay(prev, dayId, day => ({
      ...day,
      exercises: updateBlockSettings(day.exercises, blockId, updates),
    })));
  };

  const handleExerciseChange = (dayId: string, exId: string, field: keyof Exercise, val: any) => {
    setTrainingDays(prev =>
      prev.map(d => {
        if (d.id === dayId) {
          return {
            ...d,
            exercises: d.exercises.map(ex => {
              if (ex.id === exId) {
                // Si cambiamos el nombre, verificar si podemos auto-rellenar multimedia desde la biblioteca local o global
                if (field === 'nombre') {
                  try {
                    const trainerId = profile?.id || 'default';
                    const libraryKey = `evolution_exercise_library_${trainerId}`;
                    const library = JSON.parse(localStorage.getItem(libraryKey) || '{}');
                    const key = (val || '').trim().toLowerCase();

                    const foundLocal = library[key];
                    const foundGlobal = globalCatalog.find(
                      g => g.nombre.trim().toLowerCase() === key
                    );

                    let nextImageUrl = ex.image_url || '';
                    let nextGifUrl = ex.gif_url || '';
                    let nextVideoUrl = ex.video_url || '';
                    let nextDescription = (ex as any).description || '';
                    let nextNombreOriginal = ex.nombre_original || '';
                    let nextGrupoMuscular = ex.grupo_muscular || '';
                    let nextCategoria = (ex as any).categoria || '';
                    let nextSubcategoriaFuncional = (ex as any).subcategoria_funcional || '';
                    let nextTipoMetrica = (ex as any).tipo_metrica || '';
                    let nextMusculosSecundarios = (ex as any).musculos_secundarios || [];

                    const isCustomUpload = ex.image_url && ex.image_url.includes(`/${trainerId}/`);

                    if (foundLocal || foundGlobal) {
                      // Priorizar valores locales (historial) pero con fallback a valores globales si los locales están vacíos
                      nextImageUrl = (foundLocal?.imageData) || (foundGlobal?.imagen_url) || '';
                      nextGifUrl = (foundLocal?.gifData) || (foundGlobal?.gif_url) || '';
                      nextVideoUrl = (foundLocal?.videoUrl) || (foundGlobal?.video_url) || '';
                      nextDescription = (foundLocal?.description) || (foundGlobal?.descripcion) || '';
                      nextNombreOriginal = (foundGlobal?.nombre) || (foundLocal?.nombreOriginal) || '';
                      nextGrupoMuscular = (foundGlobal?.grupo_muscular) || (foundLocal?.grupoMuscular) || '';
                      nextCategoria = (foundGlobal?.categoria) || (foundLocal?.categoria) || '';
                      nextSubcategoriaFuncional = (foundGlobal?.subcategoria_funcional) || (foundLocal?.subcategoria_funcional) || '';
                      nextTipoMetrica = (foundGlobal?.tipo_metrica) || (foundLocal?.tipo_metrica) || '';
                      nextMusculosSecundarios = (foundGlobal?.musculos_secundarios) || (foundLocal?.musculos_secundarios) || [];
                      
                      if (foundLocal && foundGlobal) {
                        showToast(`✨ ¡Auto-rellenado (historial + catálogo global) para "${val}"!`, 'info');
                      } else if (foundLocal) {
                        showToast(`✨ ¡Auto-rellenado personalizado para "${val}"!`, 'info');
                      } else {
                        if (foundGlobal?.imagen_url || foundGlobal?.gif_url) {
                          showToast(`✨ ¡Auto-rellenado global para "${val}"!`, 'info');
                        } else {
                          showToast(`ℹ️ "${val}" no tiene imagen ni GIF. ¡Sube una para ayudar a otros!`, 'info');
                        }
                      }
                    } else {
                      // No hay coincidencia exacta (está escribiendo o es un ejercicio totalmente nuevo)
                      if (nextNombreOriginal) {
                        const origKey = nextNombreOriginal.trim().toLowerCase();
                        const linkedLocal = library[origKey];
                        const linkedGlobal = globalCatalog.find(
                          g => g.nombre.trim().toLowerCase() === origKey
                        );
                        
                        if (!isCustomUpload) {
                          nextImageUrl = ex.image_url || (linkedLocal?.imageData) || (linkedGlobal?.imagen_url) || '';
                          nextGifUrl = ex.gif_url || (linkedLocal?.gifData) || (linkedGlobal?.gif_url) || '';
                          nextVideoUrl = ex.video_url || (linkedLocal?.videoUrl) || (linkedGlobal?.video_url) || '';
                          nextDescription = (ex as any).description || (linkedLocal?.description) || (linkedGlobal?.descripcion) || '';
                          nextGrupoMuscular = ex.grupo_muscular || (linkedGlobal?.grupo_muscular) || (linkedLocal?.grupoMuscular) || '';
                          nextCategoria = (ex as any).categoria || (linkedGlobal?.categoria) || (linkedLocal?.categoria) || '';
                          nextSubcategoriaFuncional = (ex as any).subcategoria_funcional || (linkedGlobal?.subcategoria_funcional) || (linkedLocal?.subcategoria_funcional) || '';
                          nextTipoMetrica = (ex as any).tipo_metrica || (linkedGlobal?.tipo_metrica) || (linkedLocal?.tipo_metrica) || '';
                          nextMusculosSecundarios = (ex as any).musculos_secundarios || (linkedGlobal?.musculos_secundarios) || (linkedLocal?.musculos_secundarios) || [];
                        }
                      } else {
                        // Si la imagen actual NO es un upload personalizado, la limpiamos para no arrastrar la imagen del ejercicio anterior
                        if (!isCustomUpload) {
                          nextImageUrl = '';
                          nextGifUrl = '';
                          nextVideoUrl = '';
                          nextDescription = '';
                          nextGrupoMuscular = '';
                          nextCategoria = '';
                          nextSubcategoriaFuncional = '';
                          nextTipoMetrica = '';
                          nextMusculosSecundarios = [];
                        }
                      }
                      if (val.trim() === '') {
                        nextNombreOriginal = '';
                        nextImageUrl = '';
                        nextGifUrl = '';
                        nextVideoUrl = '';
                        nextDescription = '';
                        nextGrupoMuscular = '';
                        nextCategoria = '';
                        nextSubcategoriaFuncional = '';
                        nextTipoMetrica = '';
                        nextMusculosSecundarios = [];
                      }
                    }

                    const updatedVars = { ...ex.variables };
                    const normName = (val || '').toLowerCase().trim();
                    const marcas = periodizationConfig?.marcas_1rm || {};
                    
                    let oneRM = marcas[normName];
                    if (oneRM === undefined || oneRM === null || Number(oneRM) === 0 || String(oneRM).trim() === '' || isNaN(Number(oneRM))) {
                      const alias = mapExerciseToLiftKey(normName);
                      if (alias) {
                        const aliasVal = marcas[alias];
                        if (aliasVal && !isNaN(Number(aliasVal)) && Number(aliasVal) > 0) {
                          oneRM = Number(aliasVal);
                        }
                      }
                    }
                    
                    const numericOneRM = Number(oneRM) || 0;
                    
                    if (numericOneRM && numericOneRM > 0) {
                      const repsStr = ex.variables?.['repeticiones'] || '';
                      const repsMatch = repsStr.match(/\d+/);
                      const reps = repsMatch ? parseInt(repsMatch[0], 10) : 0;
                      
                      const rirStr = ex.variables?.['rir'] || '0';
                      const rirMatch = rirStr.match(/\d+/);
                      const targetRIR = rirMatch ? parseFloat(rirMatch[0]) : 0;
                      
                      if (reps > 0) {
                        const formula = periodizationConfig?.formula_preferida || 'epley';
                        const rounding = periodizationConfig?.redondeo_peso || 2.5;
                        const lp = getPrescribedLoadDetailed(numericOneRM, reps, targetRIR, formula, rounding);
                        const newLoad = lp.weight;
                        if (newLoad > 0) {
                          updatedVars['peso'] = `🤖 ${newLoad} kg`;
                        }
                      }
                    } else {
                      // Si el nuevo nombre no tiene 1RM, y el peso actual era autogenerado por robot, lo limpiamos
                      if (updatedVars['peso'] && updatedVars['peso'].startsWith('🤖')) {
                        delete updatedVars['peso'];
                      }
                    }

                    return {
                      ...ex,
                      nombre: val,
                      nombre_original: nextNombreOriginal,
                      image_url: nextImageUrl,
                      gif_url: nextGifUrl,
                      video_url: nextVideoUrl,
                      description: nextDescription,
                      grupo_muscular: nextGrupoMuscular,
                      categoria: nextCategoria,
                      subcategoria_funcional: nextSubcategoriaFuncional,
                      tipo_metrica: nextTipoMetrica,
                      musculos_secundarios: nextMusculosSecundarios,
                      variables: updatedVars
                    };
                  } catch (e) {
                    console.error('Error al auto-rellenar ejercicio:', e);
                  }
                }
                return { ...ex, [field]: val };
              }
              return ex;
            })
          };
        }
        return d;
      })
    );
  };

  const handleFileUpload = async (dayId: string, exId: string, field: 'image_url' | 'gif_url', file: File | null) => {
    if (!file) return;

    // 1. Obtener el nombre del ejercicio para crear un nombre de archivo limpio
    let exName = 'ejercicio';
    for (const day of trainingDays) {
      const ex = day.exercises.find(e => e.id === exId);
      if (ex) {
        exName = ex.nombre || 'ejercicio';
        break;
      }
    }

    // 2. Limpiar el nombre (sanitizar a minúsculas, guiones bajos y sin caracteres especiales)
    const nameClean = exName.trim().toLowerCase();
    const isGeneric = nameClean.startsWith('ejercicio');
    const slug = isGeneric 
      ? exId 
      : nameClean.replace(/[^a-z0-9_-]/g, '_').replace(/__+/g, '_');
      
    const ext = file.name.split('.').pop() || 'png';
    const tipo = field === 'image_url' ? 'image' : 'gif';
    const trainerId = profile?.id || 'default';
    const filePath = `${trainerId}/${slug}_${tipo}.${ext}`;

    showToast('⏳ Subiendo archivo al almacenamiento...', 'info');

    try {
      // 3. Subir el archivo al bucket "ejercicios" con upsert: true (sobrescribir si ya existe)
      const { error } = await supabase.storage
        .from('ejercicios')
        .upload(filePath, file, {
          cacheControl: '3600',
          upsert: true
        });

      if (error) throw error;

      // 4. Obtener la URL pública del archivo subido
      const { data: publicData } = supabase.storage
        .from('ejercicios')
        .getPublicUrl(filePath);

      if (!publicData || !publicData.publicUrl) {
        throw new Error('No se pudo obtener la URL pública.');
      }

      // 5. Guardar la URL pública en el ejercicio
      handleExerciseChange(dayId, exId, field, publicData.publicUrl);
      showToast('¡Archivo subido con éxito al bucket! ☁️', 'success');

      // 6. Sincronizar con ejercicios_globales si es una imagen
      if (field === 'image_url' && exName && exName.trim() && !isGeneric) {
        try {
          const nameClean = exName.trim();
          const { data: existingEx } = await supabase
            .from('ejercicios_globales')
            .select('*')
            .ilike('nombre', nameClean);

          if (existingEx && existingEx.length > 0) {
            const targetEx = existingEx[0];
            if (!targetEx.imagen_url) {
              const { error: updateError } = await supabase
                .from('ejercicios_globales')
                .update({ imagen_url: publicData.publicUrl })
                .eq('id', targetEx.id);
              if (updateError) {
                console.error('❌ Error al actualizar imagen en catálogo global:', updateError.message);
              } else {
                console.log('✅ Actualizado ejercicio global existente con nueva imagen:', nameClean);
              }
            }
          } else {
            const { error: insertError } = await supabase
              .from('ejercicios_globales')
              .insert({
                nombre: capitalizarEspanol(exName),
                grupo_muscular: 'General',
                imagen_url: publicData.publicUrl
              });
            if (insertError) {
              console.error('❌ Error al crear ejercicio global con imagen:', insertError.message);
            } else {
              console.log('✅ Creado nuevo ejercicio global con imagen:', nameClean);
            }
          }

          // Recargar catálogo global en el estado
          const { data: updatedCatalog } = await supabase
            .from('ejercicios_globales')
            .select('id, nombre, grupo_muscular, imagen_url, video_url, descripcion, gif_url, categoria, subcategoria_funcional, tipo_metrica, musculos_secundarios')
            .order('nombre');
          if (updatedCatalog) {
            setGlobalCatalog(updatedCatalog as EjercicioGlobal[]);
            setGlobalCatalogNames(updatedCatalog.map((e: any) => capitalizarEspanol(e.nombre)));
          }
        } catch (errGlobal) {
          console.warn('Error al sincronizar ejercicio en catálogo global:', errGlobal);
        }
      }
    } catch (err: any) {
      console.error('Error al subir archivo a Storage:', err);
      showToast('Error al subir archivo: ' + err.message, 'error');
    }
  };

  const handleExerciseVarChange = (dayId: string, exId: string, varId: string, val: string) => {
    setTrainingDays(prev =>
      prev.map(d => {
        if (d.id === dayId) {
          return {
            ...d,
            exercises: d.exercises.map(ex => {
              if (ex.id === exId) {
                const updatedVariables = { ...ex.variables, [varId]: val };
                
                // Si cambiaron repeticiones o rir, recalculamos el peso sugerido si tiene 1RM
                if (varId === 'repeticiones' || varId === 'rir') {
                  const normName = (ex.nombre || '').toLowerCase().trim();
                  const marcas = periodizationConfig?.marcas_1rm || {};
                  
                  // Buscar 1RM
                  let oneRM = marcas[normName];
                  if (oneRM === undefined || oneRM === null || Number(oneRM) === 0 || String(oneRM).trim() === '' || isNaN(Number(oneRM))) {
                    const alias = mapExerciseToLiftKey(normName);
                    if (alias) {
                      const aliasVal = marcas[alias];
                      if (aliasVal && !isNaN(Number(aliasVal)) && Number(aliasVal) > 0) {
                        oneRM = Number(aliasVal);
                      }
                    }
                  }
                  
                  const numericOneRM = Number(oneRM) || 0;
                  
                  if (numericOneRM && numericOneRM > 0) {
                    const repsStr = updatedVariables['repeticiones'] || '';
                    const repsMatch = repsStr.match(/\d+/);
                    const reps = repsMatch ? parseInt(repsMatch[0], 10) : 0;
                    
                    const rirStr = updatedVariables['rir'] || '0';
                    const rirMatch = rirStr.match(/\d+/);
                    const targetRIR = rirMatch ? parseFloat(rirMatch[0]) : 0;
                    
                    if (reps > 0) {
                      const formula = periodizationConfig?.formula_preferida || 'epley';
                      const rounding = periodizationConfig?.redondeo_peso || 2.5;
                      const lp = getPrescribedLoadDetailed(numericOneRM, reps, targetRIR, formula, rounding);
                      const newLoad = lp.weight;
                      if (newLoad > 0) {
                        updatedVariables['peso'] = `🤖 ${newLoad} kg`;
                      }
                    }
                  } else {
                    // Si no hay 1RM y el peso actual era autogenerado por robot, lo limpiamos
                    if (updatedVariables['peso'] && updatedVariables['peso'].startsWith('🤖')) {
                      delete updatedVariables['peso'];
                    }
                  }
                }
                
                return {
                  ...ex,
                  variables: updatedVariables
                };
              }
              return ex;
            })
          };
        }
        return d;
      })
    );
  };


  // Abrir el modal de personalización de automatización
  const handleOpenProgression = (dayId: string, exId: string, template: string) => {
    setProgModal({
      isOpen: true,
      dayId,
      exId,
      template,
      params: getDefaultParamsForTemplate(template)
    });
  };


  // Revertir la automatización de un ejercicio (Deshacer)
  const handleRevertProgression = (dayId: string, exId: string) => {
    const historyKey = `${dayId}_${exId}`;
    const previousState = exerciseHistory[historyKey];
    if (!previousState) return;

    setTrainingDays(prev =>
      prev.map(d => {
        if (d.id !== dayId) return d;
        return {
          ...d,
          exercises: d.exercises.map(ex => {
            if (ex.id !== exId) return ex;
            return {
              ...ex,
              variables: { ...previousState.variables },
              progression_notes: previousState.progression_notes,
              progression_type: previousState.progression_type as any,
              progression_params: previousState.progression_params
            };
          })
        };
      })
    );

    // Limpiar el historial para este ejercicio
    setExerciseHistory(prev => {
      const copy = { ...prev };
      delete copy[historyKey];
      return copy;
    });

    showToast(`Se revirtieron los cambios de progresión`, 'info');
  };

  // Guardar Plan
  const handleSavePlan = async () => {
    if (!clienteId) return;

    // Validar nombres de días
    for (const day of trainingDays) {
      const dayNameClean = (day.name || '').trim();
      if (!dayNameClean) {
        showToast('Hay días de entrenamiento con el nombre vacío.', 'error');
        return;
      }
    }

    setSaving(true);
    showToast('Guardando plan en la nube...', 'info');

    const compatibleTrainingDays = trainingDays.map(day => ({
      ...day,
      exercises: day.exercises.map(ex => ({
        ...ex,
        nombre: ex.nombre || '',
        nombre_original: ex.nombre_original || '',
        video_url: ex.video_url || '',
        image_url: ex.image_url || '',
        gif_url: ex.gif_url || '',
        name: ex.nombre || '',
        videoUrl: ex.video_url || '',
        imageData: ex.image_url || '',
        gifData: ex.gif_url || '',
        description: ex.description || '',
        grupo_muscular: ex.grupo_muscular || '',
        progression_notes: ex.progression_notes || '',
        progression_type: ex.progression_type,
        progression_params: ex.progression_params
      }))
    }));

    // Inyectar nombre de marca y eslogan del entrenador logueado en la portada del plan al guardar
    const compatiblePortada = {
      ...portada,
      trainerName: profile?.marca?.nombre_display || profile?.nombre || portada.trainerName || 'Evolution Lab',
      trainerEslogan: profile?.marca?.eslogan || 'NO NECESITAS ENTRENAR MÁS.\nNECESITAS ENTRENAR MEJOR.'
    };

    // Sincronizar trainingDays con la semana actual en microcycles
    const currentWeek = periodizationConfig?.semana_actual || 1;
    const updatedMicrocycles = [...microcycles];
    const existingIndex = updatedMicrocycles.findIndex(m => m.weekNumber === currentWeek);
    if (existingIndex >= 0) {
      updatedMicrocycles[existingIndex].trainingDays = compatibleTrainingDays;
    } else {
      updatedMicrocycles.push({
        weekNumber: currentWeek,
        isCompleted: false,
        trainingDays: compatibleTrainingDays
      });
    }

    const planDataPayload: PlanData = {
      portada: compatiblePortada,
      globalVariables,
      variableDefinitions,
      trainingDays: compatibleTrainingDays,
      microcycles: updatedMicrocycles,
      weekdayMapping,
      trackerConfig,
      trackerRules,
      periodizationConfig,
      weeklyTargets
    };

    try {
      // 1. Guardar en Supabase (insert o update)
      let result;
      if (existingPlanId) {
        result = await supabase
          .from('planes')
          .update({ datos_plan: planDataPayload })
          .eq('id', existingPlanId);
      } else {
        const { data: { session } } = await supabase.auth.getSession();

        // Antes de crear un plan nuevo, desactivar cualquier plan activo previo
        // del mismo cliente para evitar acumulaciones de múltiples planes activos (causa de PGRST116)
        await supabase
          .from('planes')
          .update({ activo: false })
          .eq('cliente_id', clienteId)
          .eq('activo', true);

        result = await supabase
          .from('planes')
          .insert({
            cliente_id: clienteId,
            creador_id: session?.user?.id || null,
            datos_plan: planDataPayload,
            activo: true
          })
          .select('id')
          .single();

        if (result.data) {
          setExistingPlanId(result.data.id);
        }
      }

      if (result.error) throw result.error;

      // 2. Actualizar metadatos básicos en el perfil de Supabase (inicio y vigencia)
      const { error: profError } = await supabase
        .from('profiles')
        .update({
          fecha_inicio: portada.startDate || null,
          vigencia_dias: parseInt(portada.planVigenciaPlan, 10) || 28
        })
        .eq('id', clienteId);

      if (profError) throw profError;

      // 3. Emitir actualización en tiempo real por el Broadcast Channel
      const channelName = 'plan-updates:' + clienteId;
      const channel = supabase.channel(channelName);
      channel.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          channel.send({
            type: 'broadcast',
            event: 'plan-updated',
            payload: { message: 'El entrenador ha modificado tu rutina.' }
          });
          setTimeout(() => { supabase.removeChannel(channel); }, 1000);
        }
      });

      // 4. Guardar ejercicios en la biblioteca local del entrenador para autocompletado posterior
      try {
        const trainerId = profile?.id || 'default';
        const libraryKey = `evolution_exercise_library_${trainerId}`;
        const library = JSON.parse(localStorage.getItem(libraryKey) || '{}');
        let updated = false;
        for (const day of trainingDays) {
          for (const ex of day.exercises) {
            const nameClean = ex.nombre.trim().toLowerCase();
            const gmVal = normalizeMuscleGroup(ex.grupo_muscular || '');
            if (nameClean && (ex.image_url || ex.gif_url || ex.video_url || (ex as any).description || ex.nombre_original || gmVal)) {
              if (
                !library[nameClean] ||
                (ex.image_url && library[nameClean].imageData !== ex.image_url) ||
                (ex.gif_url && library[nameClean].gifData !== ex.gif_url) ||
                (ex.video_url && library[nameClean].videoUrl !== ex.video_url) ||
                ((ex as any).description && library[nameClean].description !== (ex as any).description) ||
                (ex.nombre_original && library[nameClean].nombreOriginal !== ex.nombre_original) ||
                (gmVal && library[nameClean].grupoMuscular !== gmVal)
              ) {
                library[nameClean] = {
                  imageData: ex.image_url || library[nameClean]?.imageData || '',
                  gifData: ex.gif_url || library[nameClean]?.gifData || '',
                  videoUrl: ex.video_url || library[nameClean]?.videoUrl || '',
                  description: (ex as any).description || library[nameClean]?.description || '',
                  nombreOriginal: ex.nombre_original || library[nameClean]?.nombreOriginal || '',
                  grupoMuscular: gmVal || library[nameClean]?.grupoMuscular || ''
                };
                updated = true;
              }
            }
          }
        }
        if (updated) {
          localStorage.setItem(libraryKey, JSON.stringify(library));
          console.log(`✨ [Biblioteca de Ejercicios] Biblioteca local del entrenador ${trainerId} sincronizada:`, library);
        }
      } catch (e) {
        console.error('Error al actualizar biblioteca de ejercicios:', e);
      }

      showToast('¡Plan guardado con éxito! Sincronizado en tiempo real. ☁️', 'success');
    } catch (err: any) {
      console.error('Error al guardar plan:', err);
      showToast('Error al guardar: ' + err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '15px', justifyContent: 'center', alignItems: 'center', minHeight: '100vh', background: '#121716', color: 'var(--theme-primary)', fontFamily: 'Inter, sans-serif' }}>
        <span style={{ fontSize: '18px', fontWeight: 700, letterSpacing: '0' }}>EVOLUTION LAB</span>
        <span style={{ fontSize: '12px', opacity: 0.7 }}>Cargando Planificador de Rutina...</span>
      </div>
    );
  }

  return (
    <div style={{ background: 'transparent', minHeight: '100vh', color: 'white', paddingBottom: '60px', width: '100%', maxWidth: '100%', overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>

      {/* ── Guided Setup — primer plan ─────────────────────────────────────── */}
      {showGuidedSetup && (
        <GuidedPlanSetup
          onComplete={handleGuidedComplete}
          onSkip={() => {
            if (profile?.id) {
              localStorage.setItem(`evolution_guided_plan_v1_${profile.id}`, 'true');
            }
            setShowGuidedSetup(false);
          }}
        />
      )}

      {/* ── Tour tips — 3 tooltips contextuales post-guided ───────────────── */}
      {showTourTip > 0 && !tourComplete && (
        <div style={{
          position: 'fixed', bottom: '80px', left: '50%', transform: 'translateX(-50%)',
          zIndex: 8000, maxWidth: '380px', width: '90%',
          background: 'rgba(18, 23, 22,0.97)', border: '1px solid #91b6a144',
          borderRadius: '14px', padding: '16px 20px',
          boxShadow: 'none',
          backdropFilter: 'none',
          fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '12px', color: '#91b6a1', fontWeight: 700, letterSpacing: '0.1em', textTransform: 'none', marginBottom: '6px' }}>
                Tour rápido — {showTourTip}/3
              </div>
              <p style={{ fontSize: '13px', color: '#e5e7eb', lineHeight: 1.5, margin: 0 }}>
                {showTourTip === 1 && '📊 Volumen Semanal: Los puntos muestran si el volumen está en zona segura. Nota: Puedes volver a este plan desde "MI ENTRENAMIENTO PERSONAL" en el Dashboard.'}
                {showTourTip === 2 && '🤖 Carga Inteligente: Pasa el cursor sobre los pesos con el robot para ver la fórmula y el 1RM estimado en acción.'}
                {showTourTip === 3 && '📚 Catálogo de Protocolos: Accede a plantillas basadas en evidencia para aplicarlas con un clic y ajustarlas a tu gusto.'}
              </p>
            </div>
            <button
              onClick={() => {
                if (showTourTip < 3) {
                  setShowTourTip(t => t + 1);
                } else {
                  setShowTourTip(0);
                  setTourComplete(true);
                  setShowTourSaveReminder(true);
                }
              }}
              style={{
                flexShrink: 0, padding: '8px 16px', borderRadius: '8px',
                background: '#91b6a1', border: 'none', color: '#000',
                fontWeight: 700, fontSize: '12px', cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              {showTourTip < 3 ? 'Siguiente →' : '¡Listo!'}
            </button>
          </div>
          {/* Indicador de progreso del tour */}
          <div style={{ display: 'flex', gap: '4px', marginTop: '12px' }}>
            {[1, 2, 3].map(i => (
              <div key={i} style={{
                height: '3px', flex: 1, borderRadius: '2px',
                background: i <= showTourTip ? '#91b6a1' : 'rgba(255,255,255,0.1)',
                transition: 'background 0.3s',
              }} />
            ))}
          </div>
        </div>
      )}
      {/* HEADER PLANNER */}
      <div 
        className="top-bar planner-header-container" 
        style={{ 
          position: 'sticky',
          top: 0,
          zIndex: 1000,
          background: 'rgba(18, 23, 22, 0.88)',
          backdropFilter: 'none',
          WebkitBackdropFilter: 'none',
          borderBottom: '1px solid var(--theme-border)',
          marginBottom: '20px', 
          padding: '12px 0' 
        }}
      >
        <style>{`
          @media (max-width: 768px) {
            .planner-header-container {
              padding: 5px 0 !important;
              margin-bottom: 10px !important;
            }
            .top-bar-inner {
              gap: 6px !important;
              flex-wrap: nowrap !important;
              justify-content: space-between !important;
              align-items: center !important;
              padding: 0 10px !important;
            }
            .planner-header-left-inner {
              gap: 6px !important;
            }
            .planner-title-main {
              display: none !important;
            }
            .planner-client-name {
              font-size: 11px !important;
              max-width: 130px !important;
              white-space: nowrap;
              overflow: hidden;
              text-overflow: ellipsis;
              margin-top: 0 !important;
            }
            .btn-back-mobile {
              padding: 5px 8px !important;
              font-size: 10px !important;
              white-space: nowrap;
              border-radius: 6px !important;
            }
            .btn-save-mobile {
              padding: 6px 12px !important;
              font-size: 10px !important;
              white-space: nowrap;
              height: auto !important;
              border-radius: 6px !important;
            }
            .hide-mobile {
              display: none !important;
            }
          }
        `}</style>
        <div className="top-bar-inner" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '15px', maxWidth: '1200px', margin: '0 auto', padding: '0 20px' }}>
          
          <div className="planner-header-left-inner" style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button
               onClick={() => setShowExitConfirm(true)}
               className="btn-back-mobile"
               style={{ background: 'none', border: 'none', color: 'var(--theme-primary)', fontSize: '12px', cursor: 'pointer', fontFamily: "'Inter', sans-serif", padding: '8px 12px', borderRadius: '8px', borderStyle: 'solid', borderWidth: '1px', borderColor: 'var(--theme-border)' }}
            >
              ← Volver
            </button>
            <div>
              <h1 className="planner-title-main" style={{ fontFamily: 'Inter, sans-serif', fontSize: '15px', fontWeight: 800, margin: 0, letterSpacing: '0' }}>
                PLANIFICADOR DE RUTINA
              </h1>
              <div className="planner-client-name" style={{ fontSize: '12px', color: '#a4b0a8', marginTop: '2px' }}>
                Atleta: <span style={{ color: 'var(--theme-primary)', fontWeight: 600 }}>{clientProfile?.nombre}</span>
              </div>
            </div>
          </div>

          <button
            onClick={handleSavePlan}
            disabled={saving}
            className={`btn btn-primary btn-save-mobile ${saving ? 'button-loading' : ''}`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '10px 24px',
              transition: 'all 0.3s ease',
              opacity: saving ? 0.7 : 1
            }}
          >
            {saving ? (
              <>
                <span className="spinner-icon" style={{ width: '14px', height: '14px', borderRadius: '50%', border: '2px solid #a4b0a8', borderTop: '2px solid var(--theme-primary)' }} />
                <span>GUARDANDO...</span>
              </>
            ) : (
              <span>
                ✓ GUARDAR<span className="hide-mobile"> EN LA NUBE</span>
              </span>
            )}
          </button>

        </div>
      </div>

      <div className="container stagger-3" style={{ padding: '0 20px', maxWidth: '1200px', margin: '0 auto' }}>
        
        {/* ACTION BAR: Herramientas de Planificación */}
        <div style={{ display: 'flex', gap: '10px', marginBottom: '20px', overflowX: 'auto', WebkitOverflowScrolling: 'touch', paddingBottom: '6px', scrollbarWidth: 'none' }}>
          <button 
            onClick={() => setProtocolModalOpen(true)} 
            className="btn" 
            style={{ background: '#0284c7', border: 'none', color: '#fff', display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 'bold', whiteSpace: 'nowrap', boxShadow: 'none' }}
          >
            <span style={{ fontSize: '16px' }}>📚</span> Protocolos y Mis Plantillas
          </button>
          <button 
            onClick={() => setSaveTemplateModalOpen(true)} 
            className="btn" 
            style={{ background: 'linear-gradient(135deg, #00F2FE 0%, #4FACFE 100%)', border: 'none', color: '#04070e', display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 'bold', whiteSpace: 'nowrap', boxShadow: 'none' }}
          >
            <span style={{ fontSize: '16px' }}>💾</span> Guardar como Plantilla
          </button>
          <button 
            onClick={() => setThresholdsTableOpen(true)} 
            className="btn" 
            style={{ background: '#1A1A1A', border: '1px solid #333', color: 'white', display: 'flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap' }}
          >
            <span style={{ fontSize: '16px' }}>📊</span> Tabla MEV/MAV/MRV
          </button>
          <button 
            onClick={() => setDistributorWizardOpen(true)} 
            className="btn" 
            style={{ background: 'var(--theme-primary)', border: 'none', color: '#000', display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 'bold', whiteSpace: 'nowrap' }}
          >
            <span style={{ fontSize: '16px' }}>⚡</span> Asistente de Distribución
          </button>
        </div>

        {/* VOLUME TRACKER UI */}
        <VolumeTracker
          trainingDays={trainingDays}
          weeklyTargets={weeklyTargets}
          athleteLevel={periodizationConfig?.nivel_atleta || 'intermedio'}
          blockObjective={periodizationConfig?.objetivo || 'hipertrofia'}
        />

        <PlanCoverEditor portada={portada} onChange={handlePortadaChange} />

        {/* SECCIÓN 2: SEMANA DE ENTRENAMIENTO MAP (WEEKDAY CONFIG) */}
        <div style={{ background: 'var(--theme-card-bg)', border: '1px solid var(--theme-border)', borderRadius: '16px', padding: '20px', marginBottom: '24px', backdropFilter: 'none', WebkitBackdropFilter: 'none', boxShadow: 'none' }}>
          <h3 style={{ fontFamily: "'Inter', sans-serif", fontSize: '13px', color: 'var(--theme-primary)', letterSpacing: '0', marginBottom: '8px', marginTop: 0 }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: '6px', verticalAlign: '-1px', display: 'inline-block' }}><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> CONFIGURACIÓN DE DÍAS DE LA SEMANA
            <InfoTooltip title="Configuración de Días" body="Asocia los días de la semana con tus días de entrenamiento. Los días que dejes como 'Descanso' no aparecerán como días de entrenamiento para el atleta. Esto permite que el plan se adapte al calendario real del cliente." />
          </h3>
           <p className="desc-text" style={{ margin: '0 0 16px 0', fontSize: '12px', color: '#a4b0a8' }}>
            Asigna qué día de entrenamiento le corresponde a cada día calendario de la semana.
          </p>

          <div className="weekday-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 130px), 1fr))', gap: '10px' }}>
            {['Dom', 'Lun', 'Mar', 'Mie', 'Jue', 'Vie', 'Sab'].map((dayName, idx) => {
              const currentVal = weekdayMapping[String(idx)] ?? -1;
              return (
                <div
                  key={idx}
                  style={{
                    textAlign: 'center',
                    background: 'var(--theme-badge-bg)',
                    padding: '12px 10px',
                    border: '1px solid var(--theme-border)',
                    borderRadius: '10px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '8px',
                    transition: 'all 0.2s ease'
                  }}
                >
                  <label
                    htmlFor={`planner-weekday-${idx}`}
                    style={{
                      display: 'block',
                      fontSize: '12px',
                      fontWeight: 700,
                      textTransform: 'none',
                      letterSpacing: '0',
                      color: '#ff7e2e',
                      fontFamily: "'Inter', sans-serif",
                      cursor: 'pointer'
                    }}
                  >
                    {dayName}
                  </label>
                  <select
                    id={`planner-weekday-${idx}`}
                    value={currentVal}
                    onChange={(e) => handleWeekdayMap(String(idx), parseInt(e.target.value, 10))}
                    style={{
                      background: '#1a211e',
                      border: '1px solid rgba(255, 255, 255, 0.08)',
                      color: 'white',
                      fontSize: '12px',
                      padding: '8px 6px',
                      width: '100%',
                      borderRadius: '8px',
                      cursor: 'pointer',
                      height: '36px',
                      boxSizing: 'border-box',
                      textAlign: 'center'
                    }}
                  >
                    <option value={-1} style={{ background: '#121716', color: 'white' }}>Descanso</option>
                    {trainingDays.map((day, dIdx) => (
                      <option key={day.id} value={dIdx} style={{ background: '#121716', color: 'white' }}>
                        {day.name.substring(0, 22)}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
        </div>

        {/* SECCIÓN 3: VARIABLES GLOBALES */}
        <div style={{ background: 'var(--theme-card-bg)', border: '1px solid var(--theme-border)', borderRadius: '16px', padding: '20px', marginBottom: '24px', backdropFilter: 'none', WebkitBackdropFilter: 'none', boxShadow: 'none' }}>
          <div
            role="button"
            tabIndex={0}
            aria-expanded={variablesOpen}
            onClick={() => setVariablesOpen(!variablesOpen)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setVariablesOpen(!variablesOpen);
              }
            }}
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              cursor: 'pointer',
              userSelect: 'none'
            }}
          >
            <h3 style={{ fontFamily: "'Inter', sans-serif", fontSize: '13px', color: 'var(--theme-primary)', letterSpacing: '0', margin: 0, display: 'flex', alignItems: 'center' }}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: '6px' }}><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              VARIABLES GLOBALES Y SIGNIFICADOS
              <InfoTooltip title="Variables Globales" body="Son los parámetros que definen cada ejercicio del plan (series, repeticiones, tempo, RIR, descanso, etc.). El atleta verá estos valores como indicadores durante su entrenamiento. Puedes personalizar las definiciones para que tu cliente entienda cada concepto." />
            </h3>
            <span style={{ fontSize: '12px', color: 'var(--theme-primary)', fontWeight: 'bold', fontFamily: "'Inter', sans-serif" }}>
              {variablesOpen ? '▲ OCULTAR' : '▼ CONFIGURAR'}
            </span>
          </div>

          {variablesOpen && (
            <div style={{ marginTop: '20px' }}>
              <form onSubmit={handleAddGlobalVar} style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginBottom: '20px', alignItems: 'flex-end' }}>
                <div style={{ flex: 1, minWidth: '150px' }}>
                  <label htmlFor="new-var-label" style={{ display: 'block', fontSize: '12px', color: '#a4b0a8', fontWeight: 600, marginBottom: '6px' }}>NOMBRE VARIABLE</label>
                  <input
                    id="new-var-label"
                    type="text"
                    required
                    value={newVarLabel}
                    onChange={(e) => setNewVarLabel(e.target.value)}
                    placeholder="Ej. RPE, Tempo, Series, etc."
                    style={{ width: '100%', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px', color: 'white', padding: '10px' }}
                  />
                </div>
                <div style={{ flex: 2, minWidth: '250px' }}>
                  <label htmlFor="new-var-def" style={{ display: 'block', fontSize: '12px', color: '#a4b0a8', fontWeight: 600, marginBottom: '6px' }}>EXPLICACIÓN TEÓRICA (opcional)</label>
                  <input
                    id="new-var-def"
                    type="text"
                    value={newVarDef}
                    onChange={(e) => setNewVarDef(e.target.value)}
                    placeholder="Escribe una breve guía para el atleta..."
                    style={{ width: '100%', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px', color: 'white', padding: '10px' }}
                  />
                </div>
                <button type="submit" className="btn btn-ghost" style={{ height: '42px', padding: '0 20px' }}>Añadir Variable</button>
              </form>

              {/* Listado de variables existentes */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '20px' }}>
                {globalVariables.map(v => (
                  <span
                    key={v.id}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      background: 'rgba(255,255,255,0.03)',
                      border: '1px solid rgba(255,255,255,0.05)',
                      padding: '6px 12px',
                      borderRadius: '12px',
                      fontSize: '12px',
                      fontWeight: 600
                    }}
                  >
                    🛠️ {v.label}
                    <button
                      type="button"
                      onClick={() => handleRemoveGlobalVar(v.id)}
                      style={{ background: 'none', border: 'none', color: 'var(--color-danger)', fontSize: '12px', cursor: 'pointer', marginLeft: '8px' }}
                    >
                      ✕
                    </button>
                  </span>
                ))}
              </div>

              {/* Definiciones/Significados de las variables */}
              <div style={{ marginTop: '24px', borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: '20px' }}>
                <h4 style={{ fontFamily: "'Inter', sans-serif", fontSize: '12px', color: 'var(--theme-primary)', letterSpacing: '0', marginBottom: '8px', textTransform: 'none', marginTop: 0 }}>
                  Significados de las Variables para el Atleta
                </h4>
                <p style={{ margin: '0 0 16px 0', fontSize: '12px', color: '#a4b0a8', lineHeight: '1.4' }}>
                  Edita el significado de cada variable. Tu cliente podrá ver esta explicación al presionar el botón de información ⓘ en su panel de entrenamiento.
                </p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
                  {globalVariables.map(v => {
                    const varId = v.id.trim().toLowerCase();
                    const currentDef = variableDefinitions[varId] || '';
                    return (
                      <div key={v.id} style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.04)', borderRadius: '10px', padding: '12px' }}>
                        <label
                          htmlFor={`var-def-${varId}`}
                          style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: 'var(--theme-primary)', marginBottom: '8px', fontFamily: "'Inter', sans-serif", cursor: 'pointer' }}
                        >
                          {v.label}
                        </label>
                        <textarea
                          id={`var-def-${varId}`}
                          rows={3}
                          value={currentDef}
                          onChange={(e) => {
                            const val = e.target.value;
                            setVariableDefinitions(prev => ({
                              ...prev,
                              [varId]: val
                            }));
                          }}
                          placeholder={`Escribe la explicación teórica de ${v.label.toLowerCase()}...`}
                          style={{ width: '100%', background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '6px', color: 'white', padding: '8px', fontSize: '12px', resize: 'vertical', fontFamily: 'inherit' }}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        <PeriodizationPanel
          config={periodizationConfig}
          setConfig={setPeriodizationConfig}
          trainingDays={trainingDays}
          setTrainingDays={setTrainingDays}
          languageMode={languageMode}
          recalculatePlanWeights={recalculatePlanWeights}
          showToast={showToast}
          onOpenHelpModal={() => setIsHelpModalOpen(true)}
          onOpenCalculator={() => setShow1RMCalculator(true)}
          weeklyTargets={weeklyTargets}
        />


        <PlanDaysEditor
          trainingDays={trainingDays}
          activeTab={activeTab}
          globalCatalog={globalCatalog}
          globalVariables={globalVariables}
          periodizationConfig={periodizationConfig}
          weeklyTargets={weeklyTargets}
          exerciseHistory={exerciseHistory}
          onSelectDay={setActiveTab}
          onAddDay={handleAddDay}
          onRenameDay={handleDayNameChange}
          onRemoveDay={handleRemoveDay}
          onAddExercise={handleAddExercise}
          onRemoveExercise={handleRemoveExercise}
          onExerciseChange={handleExerciseChange}
          onVariableChange={handleExerciseVarChange}
          onUpload={handleFileUpload}
          onOpenProgression={handleOpenProgression}
          onRevertProgression={handleRevertProgression}
          onLink={handleLinkExercisesWithReorderInPlanner}
          onUngroup={handleUngroupBlockInPlanner}
          onAdjustRest={handleUpdateBlockSettingsInPlanner}
        />
      </div>

      {/* DATALIST DE AUTOCOMPLETADO GLOBAL */}
      <datalist id="evolution-exercise-list">
        {computedExerciseOptions.map(name => (
          <option key={name} value={name} />
        ))}
      </datalist>

      {/* La tarjeta del ejercicio abre el modal. El plan conserva el historial para revertir cambios. */}
      <SmartBlockBuilderModal
        progModal={progModal}
        setProgModal={setProgModal}
        trainingDays={trainingDays}
        setTrainingDays={setTrainingDays}
        setExerciseHistory={setExerciseHistory}
        showToast={showToast}
        periodizationConfig={periodizationConfig}
        setPeriodizationConfig={setPeriodizationConfig}
      />

      <Toast message={toastState.message} type={toastState.type} visible={toastState.visible} />
      <PeriodizationHelpModal isOpen={isHelpModalOpen} onClose={() => setIsHelpModalOpen(false)} />

      {thresholdsTableOpen && (
        <VolumeThresholdsTable
          onClose={() => setThresholdsTableOpen(false)}
          defaultMode={periodizationConfig?.objetivo === 'fuerza' ? 'fuerza' : 'hipertrofia'}
        />
      )}

      {distributorWizardOpen && (
        <VolumeDistributorWizard 
          onClose={() => setDistributorWizardOpen(false)} 
          onApply={handleApplyDistribution}
          athleteLevel={periodizationConfig?.nivel_atleta || 'intermedio'}
          blockObjective={periodizationConfig?.objetivo as any || 'hipertrofia'}
            initialTargets={weeklyTargets}
        />
      )}

      {protocolModalOpen && periodizationConfig && (
        <ProtocolSelectorModal
          isOpen={protocolModalOpen}
          onClose={() => setProtocolModalOpen(false)}
          objective={periodizationConfig.objetivo as any || 'hipertrofia'}
          level={periodizationConfig.nivel_atleta as any || 'intermedio'}
          trainerId={profile?.id || 'default'}
          client1RM={periodizationConfig?.marcas_1rm || {}}
          showToast={showToast}
          onApplyProtocol={(newDays: TrainingDay[], recommendedSchedule?: number[]) => {
            const trainerId = profile?.id || 'default';
            const libraryKey = `evolution_exercise_library_${trainerId}`;
            const localLibrary = JSON.parse(localStorage.getItem(libraryKey) || '{}');
            
            const enrichedDays = newDays.map((day: TrainingDay) => ({
              ...day,
              exercises: day.exercises.map((ex: Exercise) => {
                const key = (ex.nombre || '').trim().toLowerCase();
                const foundLocal = localLibrary[key];
                const foundGlobal = globalCatalog.find(g => g.nombre.trim().toLowerCase() === key);
                
                // Priorizar el catálogo global oficial sobre el caché local del entrenador
                // para evitar arrastrar descripciones o imágenes desactualizadas/rotas de planes antiguos.
                const meta = foundGlobal || foundLocal;
                if (meta) {
                  const isGlobal = !!foundGlobal;
                  return {
                    ...ex,
                    image_url: isGlobal ? (foundGlobal.imagen_url || ex.image_url) : (foundLocal.image_url || foundLocal.imageData || ex.image_url),
                    gif_url: isGlobal ? (foundGlobal.gif_url || ex.gif_url) : (foundLocal.gif_url || foundLocal.gifData || ex.gif_url),
                    video_url: isGlobal ? (foundGlobal.video_url || ex.video_url) : (foundLocal.video_url || foundLocal.videoUrl || ex.video_url),
                    description: isGlobal ? (foundGlobal.descripcion || ex.description) : (foundLocal.description || ex.description),
                    nombre_original: isGlobal ? foundGlobal.nombre : (foundLocal.nombre_original || ex.nombre_original),
                    grupo_muscular: isGlobal ? foundGlobal.grupo_muscular : (foundLocal.grupo_muscular || ex.grupo_muscular)
                  };
                }
                return ex;
              })
            }));
            
            const mergedDays = mergeProtocolIntoExistingPlan(enrichedDays, trainingDays, true);
            const finalDays = recalculatePlanWeights(mergedDays, periodizationConfig?.marcas_1rm || {});
            setTrainingDays(finalDays);
            
            if (recommendedSchedule && recommendedSchedule.length === 7) {
              const newMapping: Record<string, number> = {};
              recommendedSchedule.forEach((val: number, idx: number) => {
                newMapping[String(idx)] = val;
              });
              setWeekdayMapping(newMapping);
              showToast('✅ Protocolo cargado con distribución de descanso sugerida según la evidencia.', 'success');
            } else {
              showToast('✅ Protocolo de entrenamiento cargado y adaptado.', 'success');
            }
          }}
        />
      )}

      {/* Save Template Modal */}
      {saveTemplateModalOpen && (
        <SaveTemplateModal
          isOpen={saveTemplateModalOpen}
          onClose={() => setSaveTemplateModalOpen(false)}
          trainerId={profile?.id || 'default'}
          trainingDays={trainingDays}
          weeklyTargets={weeklyTargets}
          globalVariables={globalVariables}
          periodizationConfig={periodizationConfig}
          showToast={showToast}
          onSaveSuccess={() => {
            setSaveTemplateModalOpen(false);
          }}
        />
      )}

      {/* Exit Confirmation / Save Reminder Modal */}
      {showExitConfirm && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(5, 8, 16, 0.85)', backdropFilter: 'none',
          zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px',
          fontFamily: "'Inter', sans-serif"
        }}>
          <div style={{
            background: 'linear-gradient(135deg, #1e293b 0%, #1a211e 100%)',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            boxShadow: 'none',
            borderRadius: '20px', maxWidth: '440px', width: '100%', padding: '24px',
            color: 'white', textAlign: 'center'
          }}>
            <div style={{ fontSize: '40px', marginBottom: '12px' }}>☁️</div>
            <h3 style={{ fontSize: '18px', fontWeight: 800, margin: '0 0 10px 0', color: '#91b6a1' }}>
              ¿Guardaste tus cambios en la nube?
            </h3>
            <p style={{ fontSize: '13px', color: 'rgba(255,255,255,0.7)', lineHeight: 1.5, margin: '0 0 20px 0' }}>
              Para que tu atleta (o tú mismo) pueda ver las rutinas actualizadas, las sugerencias del robot inteligente y los gráficos en tiempo real, asegúrate de guardar el plan.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <button
                onClick={async () => {
                  setShowExitConfirm(false);
                  await handleSavePlan();
                  navigate('/trainer');
                }}
                style={{
                  width: '100%', background: 'linear-gradient(135deg, #0ea5e9 0%, #0284c7 100%)',
                  color: 'white', border: 'none', borderRadius: '8px', padding: '12px',
                  fontSize: '13px', fontWeight: 800, cursor: 'pointer',
                  boxShadow: 'none'
                }}
              >
                ✓ Guardar cambios y Salir
              </button>
              <button
                onClick={() => {
                  setShowExitConfirm(false);
                  navigate('/trainer');
                }}
                style={{
                  width: '100%', background: 'rgba(239, 68, 68, 0.1)',
                  color: '#f87171', border: '1px solid rgba(239, 68, 68, 0.2)', borderRadius: '8px', padding: '12px',
                  fontSize: '13px', fontWeight: 700, cursor: 'pointer'
                }}
              >
                Salir sin Guardar
              </button>
              <button
                onClick={() => setShowExitConfirm(false)}
                style={{
                  width: '100%', background: 'rgba(255,255,255,0.05)',
                  color: '#a4b0a8', border: 'none', borderRadius: '8px', padding: '12px',
                  fontSize: '13px', fontWeight: 600, cursor: 'pointer'
                }}
              >
                Seguir Editando
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tour Complete / Save Reminder Modal */}
      {showTourSaveReminder && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(5, 8, 16, 0.85)', backdropFilter: 'none',
          zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px',
          fontFamily: "'Inter', sans-serif"
        }}>
          <div style={{
            background: 'linear-gradient(135deg, #1a211e 0%, #090d16 100%)',
            border: '1px solid rgba(145, 182, 161, 0.2)',
            boxShadow: 'none',
            borderRadius: '20px', maxWidth: '440px', width: '100%', padding: '24px',
            color: 'white', textAlign: 'center'
          }}>
            <div style={{ fontSize: '40px', marginBottom: '12px' }}>🎉</div>
            <h3 style={{ fontSize: '18px', fontWeight: 800, margin: '0 0 10px 0', color: '#91b6a1' }}>
              ¡Tour Completado con Éxito!
            </h3>
            <p style={{ fontSize: '13px', color: 'rgba(255,255,255,0.7)', lineHeight: 1.5, margin: '0 0 20px 0' }}>
              ¡Listo! Ahora tienes el control científico total de tu plan de práctica. Recuerda que para consolidar y guardar de manera segura todo tu progreso en la base de datos, debes pulsar el botón <strong>"✓ GUARDAR"</strong> arriba a la derecha.
            </p>
            <button
              onClick={() => setShowTourSaveReminder(false)}
              style={{
                width: '100%', background: '#91b6a1',
                color: '#000', border: 'none', borderRadius: '8px', padding: '12px',
                fontSize: '13px', fontWeight: 800, cursor: 'pointer',
                boxShadow: 'none'
              }}
            >
              Comenzar a Planificar 🏋️
            </button>
          </div>
        </div>
      )}

      {/* 🧮 Interactive 1RM Calculator Modal */}
      {show1RMCalculator && <PlannerRMCalculator trainingDays={trainingDays} marks={periodizationConfig?.marcas_1rm || {}} onClose={() => setShow1RMCalculator(false)} showToast={showToast} onApply={(lift, kg, formula) => {
        const marks = { ...(periodizationConfig?.marcas_1rm || {}), [lift]: kg };
        setPeriodizationConfig(prev => prev ? { ...prev, marcas_1rm: marks, formula_preferida: formula } : prev);
        setTrainingDays(days => recalculatePlanWeights(days, marks));
        showToast(`1RM estimado de ${kg} kg aplicado a ${lift}.`, 'success');
      }} />}

    </div>
  );
};

export default PlanPlanner;
