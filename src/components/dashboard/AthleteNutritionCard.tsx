import React, { useState, useEffect, useMemo } from 'react';
import { flushSync } from 'react-dom';
import { NutritionPlan, NutritionDay, NutritionReportBrand } from '../../types/nutrition.types';
import {
  calculateDayTotals,
  calculateMealTotals,
  getPlanOffline,
  savePlanOffline,
  sortMealsChronologically,
  DAYS_OF_WEEK,
} from '../../lib/nutritionEngine';
import { supabase } from '../../lib/supabaseClient';
import { useSupabase } from '../../context/SupabaseContext';
import { AthleteFoodSubstitutionModal } from '../nutrition/AthleteFoodSubstitutionModal';
import { FoodEquivalentOption, MealFoodItem } from '../../types/nutrition.types';
import { getAutomaticEquivalents, normalizeFoodSearchText } from '../../lib/nutritionEngine';
import { intakeDateKey, intakeDateOffset, intakePortion, intakeSlot, intakeWeekday, intakeWeekStart, type IntakeRecord, type IntakeTarget, type IntakeData } from '../../lib/nutritionIntake';
import { IntakeDateInput, IntakeMacros, NutritionIntakeEditor, NutritionIntakeEntries } from '../nutrition/NutritionIntakeJournal';
import { useNutritionIntake } from '../nutrition/useNutritionIntake';

interface AthleteNutritionCardProps {
  clienteId: string;
  trainerProfile?: NutritionReportBrand | null;
  defaultExpanded?: boolean;
}

export const AthleteNutritionCard: React.FC<AthleteNutritionCardProps> = ({
  clienteId,
  trainerProfile,
  defaultExpanded = true,
}) => {
  const { profile } = useSupabase();
  const [plan, setPlan] = useState<NutritionPlan | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [downloadingPdf, setDownloadingPdf] = useState<boolean>(false);
  const [pdfReport, setPdfReport] = useState<React.ReactNode>(null);
  const [pdfError, setPdfError] = useState(false);
  const [pdfScope, setPdfScope] = useState<'all' | 'current'>('all');
  const [resolvedTrainer, setResolvedTrainer] = useState<NutritionReportBrand | null>(trainerProfile ?? null);
  const today = intakeDateKey();
  const [chosenDate, setChosenDate] = useState<string>();
  const date = chosenDate ?? today;
  const selectedDayKey = intakeWeekday(date);
  const weekStart = intakeWeekStart(date);
  const visibleDates = DAYS_OF_WEEK.map((day, index) => ({ ...day, date: intakeDateOffset(weekStart, index) }));
  const intake = useNutritionIntake(clienteId, date);
  const [intakeTarget, setIntakeTarget] = useState<IntakeTarget | null>(null);
  const recordedBySlot = new Map(intake.records.map(row => [row.clave, row]));

  // Estado colapsado / desplegable para evitar scrolls excesivos
  const [isExpanded, setIsExpanded] = useState<boolean>(() => {
    const saved = typeof window !== 'undefined' ? localStorage.getItem('athlete_nutrition_card_expanded') : null;
    if (saved !== null) return saved === 'true';
    return defaultExpanded ?? true;
  });

  const toggleExpanded = () => {
    setIsExpanded((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('athlete_nutrition_card_expanded', String(next));
      } catch {
        // Ignorar excepciones de almacenamiento
      }
      return next;
    });
  };

  const subsStorageKey = `athlete_nutrition_subs_${clienteId}_${date}`;
  const [editedSubstitutions, setEditedSubstitutions] = useState<{ key: string; options: Record<string, FoodEquivalentOption> }>();
  const activeSubstitutions = useMemo<Record<string, FoodEquivalentOption>>(() => {
    if (editedSubstitutions?.key === subsStorageKey) return editedSubstitutions.options;
    try {
      return JSON.parse(localStorage.getItem(subsStorageKey) ?? '{}') ?? {};
    } catch {
      return {};
    }
  }, [editedSubstitutions, subsStorageKey]);

  const [substitutionModalOpen, setSubstitutionModalOpen] = useState(false);
  const [substitutionTarget, setSubstitutionTarget] = useState<{
    food: MealFoodItem;
    mealId: string;
    foodKey: string;
    legacyKey: string;
    approvedOptions: FoodEquivalentOption[];
  } | null>(null);

  const handleOpenSubstitution = (mealId: string, food: MealFoodItem) => {
    let targetPrescribedFood = food;
    if (food.nombreOriginal && currentDay) {
      const origMeal = currentDay.meals.find((m) => m.id === mealId);
      const origFood = origMeal?.foods.find((f) => f.id === food.id);
      if (origFood) {
        targetPrescribedFood = origFood;
      }
    }

    const key = normalizeFoodSearchText(targetPrescribedFood.nombre);
    const subKey = intakeSlot(mealId, food.id);
    const configured = plan?.datos_plan?.equivalencias?.[key];
    const allOptions = Array.isArray(configured) ? configured : getAutomaticEquivalents(targetPrescribedFood);
    const approved = allOptions.filter((opt) => opt.activo !== false);

    setSubstitutionTarget({
      food: targetPrescribedFood,
      mealId,
      foodKey: subKey,
      legacyKey: `${mealId}_${key}`,
      approvedOptions: approved,
    });
    setSubstitutionModalOpen(true);
  };

  const handleApplySubstitution = (selectedOption: FoodEquivalentOption) => {
    if (!substitutionTarget) return;
    const subKey = substitutionTarget.foodKey;
    const nextSubs = { ...activeSubstitutions, [subKey]: selectedOption };
    setEditedSubstitutions({ key: subsStorageKey, options: nextSubs });
    try {
      localStorage.setItem(subsStorageKey, JSON.stringify(nextSubs));
    } catch {
      // Ignorar excepciones de localStorage
    }
  };

  const handleRevertSubstitution = () => {
    if (!substitutionTarget) return;
    const subKey = substitutionTarget.foodKey;
    const nextSubs = { ...activeSubstitutions };
    delete nextSubs[subKey];
    delete nextSubs[substitutionTarget.legacyKey];
    setEditedSubstitutions({ key: subsStorageKey, options: nextSubs });
    try {
      localStorage.setItem(subsStorageKey, JSON.stringify(nextSubs));
    } catch {
      // Ignorar excepciones de localStorage
    }
  };

  // Resolver el perfil del entrenador si no vino directamente por props
  useEffect(() => {
    if (trainerProfile) {
      setResolvedTrainer(trainerProfile);
      return;
    }

    if (plan?.entrenador_id) {
      void (async () => {
        try {
          const { data } = await supabase
            .from('perfiles')
            .select('*')
            .eq('id', plan.entrenador_id)
            .maybeSingle();
          if (data) setResolvedTrainer(data);
        } catch (err: unknown) {
          console.warn('No se pudo cargar perfil del entrenador para branding de dieta:', err);
        }
      })();
    }
  }, [trainerProfile, plan?.entrenador_id]);

  // Cargar plan activo
  useEffect(() => {
    let isMounted = true;
    const fetchPlan = async () => {
      setLoading(true);
      const offlinePlan = await getPlanOffline(clienteId).catch(() => undefined);
      if (!isMounted) return;
      setPlan(offlinePlan ?? null);
      if (offlinePlan || !navigator.onLine) setLoading(false);
      if (!navigator.onLine) return;
      try {
        const { data, error } = await supabase
          .from('planes_nutricionales')
          .select('*')
          .eq('cliente_id', clienteId)
          .eq('activo', true)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (!error && isMounted) {
          setPlan(data as NutritionPlan | null);
          if (data) await savePlanOffline(data as NutritionPlan);
        }
      } catch (err) {
        console.error('Error al cargar plan de atleta:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchPlan();

    return () => {
      isMounted = false;
    };
  }, [clienteId]);

  const currentDay: NutritionDay | undefined = useMemo(() => {
    if (!plan) return undefined;
    const { days } = plan.datos_plan;
    return days[selectedDayKey] ?? days.todos ?? (plan.modo === 'diario_unico' ? Object.values(days)[0] : undefined);
  }, [plan, selectedDayKey]);

  // Aplicar visualmente la sustitución elegida para la fecha.
  const effectiveMeals = useMemo(() => {
    if (!currentDay || !currentDay.meals) return [];
    const hasSubs = Object.keys(activeSubstitutions).length > 0;
    if (!hasSubs) {
      return currentDay.meals;
    }

    return currentDay.meals.map((meal) => {
      const updatedFoods = meal.foods.map((food) => {
        const originalName = food.nombreOriginal || food.nombre;
        const subKey = `${meal.id}_${normalizeFoodSearchText(originalName)}`;
        const sub = activeSubstitutions[intakeSlot(meal.id, food.id)] ?? activeSubstitutions[subKey];
        if (!sub) return food;
        return {
          ...food,
          foodId: sub.foodId,
          nombreOriginal: originalName,
          nombre: sub.nombre,
          grupo: sub.grupo,
          cantidad: sub.cantidad,
          cantidadBase: sub.cantidad,
          unidad: sub.unidad,
          gramosPorUnidad: undefined,
          calorias: sub.calorias,
          proteina: sub.proteina,
          carbohidratos: sub.carbohidratos,
          grasa: sub.grasa,
          caloriasBase: sub.calorias,
          proteinaBase: sub.proteina,
          carbohidratosBase: sub.carbohidratos,
          grasaBase: sub.grasa,
          esSustituido: true,
        };
      });
      return { ...meal, foods: updatedFoods };
    });
  }, [currentDay, activeSubstitutions]);

  // Comidas ordenadas en riguroso orden cronológico por hora
  const sortedMeals = useMemo(() => {
    return sortMealsChronologically(effectiveMeals);
  }, [effectiveMeals]);

  const dayTotals = useMemo(() => {
    return calculateDayTotals({
      id: currentDay?.id || 'day-effective',
      diaSemana: selectedDayKey,
      nombre: currentDay?.nombre || 'Día',
      meals: currentDay?.meals ?? [],
    });
  }, [currentDay, selectedDayKey]);

  // Plan con las sustituciones del atleta reflejadas en memoria para la exportación del PDF
  const planForPdf = useMemo(() => {
    if (!plan || !currentDay) return plan;
    const hasSubs = Object.keys(activeSubstitutions).length > 0;
    if (!hasSubs) return plan;

    const updatedDays = { ...plan.datos_plan.days };
    const key = updatedDays[selectedDayKey] ? selectedDayKey : currentDay.diaSemana;
    updatedDays[key] = { ...currentDay, meals: effectiveMeals };
    return {
      ...plan,
      datos_plan: {
        ...plan.datos_plan,
        days: updatedDays,
      },
    };
  }, [plan, currentDay, activeSubstitutions, selectedDayKey, effectiveMeals]);

  const editIntake = (row: IntakeRecord, datos: IntakeData) =>
    setIntakeTarget({ fecha: row.fecha, clave: row.clave, datos, registrado: true });

  const registerIntake = (mealId: string, mealName: string, food: MealFoodItem) => {
    const clave = intakeSlot(mealId, food.id);
    const previous = recordedBySlot.get(clave);
    if (previous?.datos) {
      editIntake(previous, previous.datos);
      return;
    }
    const prescribed = currentDay?.meals.find(meal => meal.id === mealId)?.foods.find(item => item.id === food.id);
    if (!prescribed || prescribed.cantidad <= 0 || food.cantidad <= 0 || date > intakeDateKey()) return;
    const portion = intakePortion(food);
    setIntakeTarget({ fecha: date, clave, registrado: false,
      datos: { comida: mealName, planeado: intakePortion(prescribed), referencia: portion, consumido: portion } });
  };

  const journal = (
    <section className="nutrition-intake-summary" aria-label="Consumo registrado">
      <IntakeDateInput date={date} onChange={setChosenDate} />
      <h4>Consumo registrado</h4>
      {intake.loading ? <p role="status">Cargando consumo…</p> :
        <NutritionIntakeEntries records={intake.records} onEdit={editIntake} />}
      {intake.records.some(row => row.pending) &&
        <p role="status">Cambios guardados en este dispositivo. Pendiente de sincronizar.</p>}
      {intake.error && <div className="nutrition-intake-actions">
        <span role="status">No se pudo completar la sincronización.</span>
        <button type="button" className="btn btn-ghost" onClick={intake.retry}>Reintentar</button>
      </div>}
      {intakeTarget && <NutritionIntakeEditor target={intakeTarget} onClose={() => setIntakeTarget(null)}
        onSave={data => intake.save(intakeTarget.fecha, intakeTarget.clave, data)} />}
    </section>
  );

  const handleDownloadPDF = async () => {
    if (!plan || downloadingPdf) return;
    setDownloadingPdf(true);
    setPdfError(false);
    try {
      const scopeSuffix = pdfScope === 'all' ? 'Semana_Completa' : (currentDay?.nombre || selectedDayKey);
      const filename = `Plan_Nutricional_${(profile?.nombre || 'Atleta').replace(/\s+/g, '_')}_${scopeSuffix}.pdf`;
      const [{ generateNutritionPDF }, { NutritionReportPDF }] = await Promise.all([
        import('../../lib/nutritionPdf'),
        import('../nutrition/NutritionReportPDF'),
      ]);
      flushSync(() => setPdfReport(
        <NutritionReportPDF
          plan={planForPdf || plan}
          atletaNombre={profile?.nombre || 'Atleta'}
          trainerProfile={resolvedTrainer}
          activeDayKey={pdfScope === 'all' ? 'todos' : selectedDayKey}
          aguaRecomendada={planForPdf?.datos_plan?.aguaRecomendada || plan.datos_plan?.aguaRecomendada}
        />
      ));
      await generateNutritionPDF('athlete-pdf-render', filename);
    } catch (err) {
      console.error('Error al generar PDF:', err);
      setPdfError(true);
    } finally {
      setPdfReport(null);
      setDownloadingPdf(false);
    }
  };

  if (loading) {
    return (
      <div
        style={{
          background: 'rgba(255, 255, 255, 0.02)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: '16px',
          padding: '24px',
          textAlign: 'center',
          color: '#a4b0a8',
          fontFamily: "'Inter', sans-serif",
          fontSize: '12px',
        }}
      >
        Cargando plan nutricional...
      </div>
    );
  }

  if (!plan) {
    return (
      <div
        style={{
          background: 'linear-gradient(180deg, rgba(145, 182, 161, 0.04) 0%, rgba(255, 255, 255, 0.01) 100%)',
          border: '1px solid rgba(145, 182, 161, 0.2)',
          borderRadius: '16px',
          padding: '28px',
          textAlign: 'center',
          color: '#ffffff',
        }}
      >
        <div style={{ fontSize: '36px', marginBottom: '8px' }}>🥗</div>
        <h3 style={{ margin: '0 0 6px', fontFamily: "'Inter', sans-serif", fontSize: '16px', color: '#91b6a1' }}>
          PLAN NUTRICIONAL Y MACROS
        </h3>
        <p style={{ margin: '0 auto', maxWidth: '420px', fontSize: '13px', color: 'rgba(255,255,255,0.7)', lineHeight: 1.5 }}>
          Aún no tienes un plan alimenticio activo asignado. Consulta con tu entrenador para realizar tu valoración antropométrica y programar tu dieta personalizada.
        </p>
        {journal}
      </div>
    );
  }

  return (
    <div
      style={{
        background: 'linear-gradient(180deg, rgba(145, 182, 161, 0.06) 0%, rgba(13, 19, 34, 0.8) 100%)',
        border: '1px solid rgba(145, 182, 161, 0.3)',
        borderRadius: '16px',
        padding: '16px 20px',
        boxShadow: 'none',
        color: '#ffffff',
        fontFamily: "'Inter', sans-serif",
      }}
    >
      {/* CABECERA PRINCIPAL / ACORDEÓN DESPLEGABLE */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px',
        }}
      >
        <button
          type="button"
          onClick={toggleExpanded}
          style={{
            background: 'none',
            border: 'none',
            padding: 0,
            textAlign: 'left',
            cursor: 'pointer',
            flex: '1 1 240px',
            color: 'inherit',
            font: 'inherit',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span
              style={{
                fontSize: '12px',
                fontFamily: "'Inter', sans-serif",
                fontWeight: 800,
                background: 'var(--theme-primary, #91b6a1)',
                color: '#000',
                padding: '2px 8px',
                borderRadius: '4px',
              }}
            >
              🥗 MI DIETA
            </span>
            <h3 style={{ margin: 0, fontSize: '15px', fontFamily: "'Inter', sans-serif", color: '#fff' }}>
              {plan.nombre}
            </h3>
            {plan.objetivo && (
              <span
                style={{
                  fontSize: '12px',
                  color: '#91b6a1',
                  border: '1px solid rgba(145, 182, 161, 0.3)',
                  background: 'rgba(145, 182, 161, 0.1)',
                  padding: '1px 6px',
                  borderRadius: '4px',
                  fontWeight: 600,
                }}
              >
                {plan.objetivo}
              </span>
            )}
          </div>
          <span style={{ fontSize: '12px', color: '#a4b0a8', marginTop: '4px', display: 'block' }}>
            {isExpanded
              ? 'Toca para contraer y reducir el scroll de la pantalla'
              : 'Toca para desplegar las comidas del día y registrar alimentos consumidos'}
          </span>
        </button>

        {/* ACCIONES RÁPIDAS EN CABECERA */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={handleDownloadPDF}
            disabled={downloadingPdf}
            title={pdfScope === 'all' ? 'Descargar plan de la semana completa en PDF' : `Descargar día ${selectedDayKey} en PDF`}
            style={{
              background: 'rgba(145, 182, 161, 0.12)',
              border: '1px solid rgba(145, 182, 161, 0.4)',
              color: '#91b6a1',
              borderRadius: '8px',
              padding: '6px 12px',
              fontSize: '12px',
              fontWeight: 700,
              fontFamily: "'Inter', sans-serif",
              cursor: downloadingPdf ? 'wait' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'all 0.2s ease',
            }}
          >
            {downloadingPdf ? '⏳ Generando...' : '📄 Descargar PDF'}
          </button>

          <button
            type="button"
            onClick={toggleExpanded}
            aria-expanded={isExpanded}
            style={{
              background: isExpanded ? 'rgba(255, 255, 255, 0.08)' : 'rgba(145, 182, 161, 0.18)',
              border: isExpanded ? '1px solid rgba(255, 255, 255, 0.2)' : '1px solid #91b6a1',
              color: isExpanded ? 'rgba(255, 255, 255, 0.85)' : '#ffffff',
              borderRadius: '8px',
              padding: '6px 12px',
              fontSize: '12px',
              fontWeight: 700,
              fontFamily: "'Inter', sans-serif",
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'all 0.2s ease',
            }}
          >
            <span>{isExpanded ? 'Ocultar' : 'Ver Comidas'}</span>
            <span style={{ fontSize: '12px' }}>{isExpanded ? '▲' : '▼'}</span>
          </button>
        </div>
      </div>

      <section className="nutrition-intake-summary" aria-label="Planeado">
        <h4>Planeado en la dieta vigente · {DAYS_OF_WEEK.find(day => day.key === selectedDayKey)?.label}</h4>
        <IntakeMacros totals={dayTotals} />
        <p>Meta del día · <IntakeMacros totals={{ calorias: plan.target_calorias, proteina: plan.target_proteina_g,
          carbohidratos: plan.target_carbohidratos_g, grasa: plan.target_grasa_g }} /></p>
      </section>
      {journal}

      {/* CONTENIDO DESPLEGABLE COMPLETO (Solo visible cuando isExpanded === true) */}
      {isExpanded && (
        <div style={{ marginTop: '16px' }}>
          {/* BARRA DE ALCANCE DEL PDF */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '10px',
              background: 'rgba(0, 0, 0, 0.3)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '10px',
              padding: '8px 12px',
              marginBottom: '14px',
            }}
          >
            <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.7)', fontWeight: 600 }}>
              Formato de descarga PDF:
            </div>
            <div
              style={{
                display: 'inline-flex',
                background: 'rgba(0, 0, 0, 0.4)',
                borderRadius: '8px',
                padding: '2px',
                border: '1px solid rgba(255, 255, 255, 0.1)',
              }}
            >
              <button
                type="button"
                onClick={() => setPdfScope('all')}
                style={{
                  padding: '4px 10px',
                  fontSize: '12px',
                  borderRadius: '6px',
                  border: 'none',
                  background: pdfScope === 'all' ? 'var(--theme-primary, #91b6a1)' : 'transparent',
                  color: pdfScope === 'all' ? '#000000' : 'rgba(255, 255, 255, 0.7)',
                  fontWeight: 700,
                  cursor: 'pointer',
                  fontFamily: "'Inter', sans-serif",
                }}
              >
                📅 Semana Completa
              </button>
              <button
                type="button"
                onClick={() => setPdfScope('current')}
                style={{
                  padding: '4px 10px',
                  fontSize: '12px',
                  borderRadius: '6px',
                  border: 'none',
                  background: pdfScope === 'current' ? 'var(--theme-primary, #91b6a1)' : 'transparent',
                  color: pdfScope === 'current' ? '#000000' : 'rgba(255, 255, 255, 0.7)',
                  fontWeight: 700,
                  cursor: 'pointer',
                  fontFamily: "'Inter', sans-serif",
                }}
              >
                🔍 Solo {currentDay?.nombre || selectedDayKey}
              </button>
            </div>
          </div>

          {/* SELECTOR DE DÍAS */}
          <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '8px', marginBottom: '14px' }}>
            {visibleDates.map((d) => {
              const isSelected = selectedDayKey === d.key;
              const isToday = today === d.date;
              return (
                <button
                  key={d.key}
                  type="button"
                  onClick={() => setChosenDate(d.date)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '8px',
                    border: isSelected ? '1px solid #91b6a1' : '1px solid rgba(255, 255, 255, 0.1)',
                    background: isSelected ? 'rgba(145, 182, 161, 0.2)' : 'rgba(255, 255, 255, 0.03)',
                    color: isSelected ? '#91b6a1' : 'rgba(255, 255, 255, 0.7)',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {d.label} {isToday && '⭐'}
                </button>
              );
            })}
          </div>

          {/* COMIDAS DEL DÍA EN ORDEN CRONOLÓGICO */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {sortedMeals.map((meal) => {
              const mTotals = calculateMealTotals(meal.foods);
              return (
                <div
                  key={meal.id}
                  style={{
                    background: 'rgba(255, 255, 255, 0.02)',
                    border: '1px solid rgba(255, 255, 255, 0.08)',
                    borderRadius: '10px',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '10px 14px',
                      background: 'rgba(255, 255, 255, 0.04)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontSize: '13px', fontWeight: 800 }}>{meal.nombre}</span>
                      {meal.horario && (
                        <span style={{ fontSize: '12px', color: '#a4b0a8' }}>
                          🕒 {meal.horario}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.7)' }}>
                      <strong>{mTotals.calorias} kcal</strong>
                    </div>
                  </div>

                  <div style={{ padding: '8px 12px' }}>
                    {meal.foods.length === 0 ? (
                      <div style={{ fontSize: '12px', color: '#a4b0a8', fontStyle: 'italic' }}>
                        Sin alimentos asignados para esta comida.
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        {meal.foods.map((food, index) => {
                          const recorded = recordedBySlot.get(intakeSlot(meal.id, food.id))?.datos;
                          const mayRecord = date <= today && food.cantidad > 0;
                          return (
                            <div key={food.id || index} className="nutrition-intake-food">
                              <div>
                                <strong>{food.nombre}</strong>
                                <div>{food.cantidad} {food.unidad} · {food.calorias} kcal{food.esSustituido ? ' · Sustitución elegida' : ''}</div>
                              </div>
                              <button type="button" className="btn btn-ghost" disabled={!mayRecord}
                                aria-label={`${recorded ? 'Editar registro' : 'Registrar consumo'} de ${food.nombre}`}
                                onClick={() => registerIntake(meal.id, meal.nombre, food)}>
                                {recorded ? 'Registrado' : 'Registrar'}
                              </button>
                              <button type="button" className="btn btn-ghost" disabled={date > today}
                                aria-label={`${food.esSustituido ? 'Cambiar sustitución de' : 'Sustituir'} ${food.nombre}`}
                                onClick={() => handleOpenSubstitution(meal.id, food)}>
                                {food.esSustituido ? 'Cambiar' : 'Sustituir'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* RECOMENDACIONES DEL ENTRENADOR */}
          {plan.recomendaciones && (
            <div
              style={{
                marginTop: '16px',
                background: 'rgba(145, 182, 161, 0.05)',
                border: '1px solid rgba(145, 182, 161, 0.2)',
                borderRadius: '10px',
                padding: '12px 14px',
              }}
            >
              <span style={{ fontSize: '12px', color: '#91b6a1', fontWeight: 800 }}>
                📋 PAUTAS DE TU ENTRENADOR:
              </span>
              <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'rgba(255,255,255,0.8)', lineHeight: 1.5, whiteSpace: 'pre-line' }}>
                {plan.recomendaciones}
              </p>
            </div>
          )}

          {/* BOTÓN INFERIOR PARA COLAPSAR Y REDUCIR EL SCROLL */}
          <div style={{ textAlign: 'center', marginTop: '16px' }}>
            <button
              type="button"
              onClick={toggleExpanded}
              style={{
                background: 'rgba(255, 255, 255, 0.04)',
                border: '1px solid rgba(255, 255, 255, 0.15)',
                borderRadius: '8px',
                color: 'rgba(255, 255, 255, 0.7)',
                padding: '8px 18px',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
                fontFamily: "'Inter', sans-serif",
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <span>▲ Ocultar detalle de comidas</span>
            </button>
          </div>
        </div>
      )}

      {pdfError && <p role="alert">No se pudo descargar el PDF. Intenta de nuevo cuando tengas conexión.</p>}

      {/* The export source is needed only while generating the file. */}
      {pdfReport && <div
        style={{
          position: 'fixed',
          left: 0,
          top: 0,
          width: '794px',
          minWidth: '794px',
          maxWidth: '794px',
          opacity: 0,
          pointerEvents: 'none',
          zIndex: -9999,
        }}
        aria-hidden="true"
      >
        <div id="athlete-pdf-render" style={{ width: '794px', minWidth: '794px', maxWidth: '794px', backgroundColor: '#ffffff' }}>
          {pdfReport}
        </div>
      </div>}

      {/* MODAL DE SUSTITUCIÓN DE ALIMENTO DEL ATLETA */}
      {substitutionTarget && (
        <AthleteFoodSubstitutionModal
          isOpen={substitutionModalOpen}
          onClose={() => {
            setSubstitutionModalOpen(false);
            setSubstitutionTarget(null);
          }}
          originalFood={substitutionTarget.food}
          approvedOptions={substitutionTarget.approvedOptions}
          currentSubstitution={activeSubstitutions[substitutionTarget.foodKey] ?? activeSubstitutions[substitutionTarget.legacyKey] ?? null}
          onApplySubstitution={handleApplySubstitution}
          onRevertToOriginal={handleRevertSubstitution}
        />
      )}
    </div>
  );
};

export default AthleteNutritionCard;
