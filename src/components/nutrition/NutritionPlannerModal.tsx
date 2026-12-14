import React, { useState, useMemo, useId } from 'react';
import type { DayOfWeek, FoodEquivalentOption } from '../../types/nutrition.types';
import { Profile, ValoracionAntropometrica } from '../../types/database.types';
import { calculateWaterRequirement } from '../../lib/anthropometryEngine';
import {
  copyNutritionDay,
  calculateDayTotals,
  calculateCompliance,
  DAYS_OF_WEEK,
  round1,
  normalizeFoodSearchText,
  getUniquePrescribedFoods,
} from '../../lib/nutritionEngine';
import { supabase } from '../../lib/supabaseClient';
import { useModalA11y } from '../../hooks/useModalA11y';
import FoodSelectorModal from './FoodSelectorModal';
import './NutritionEditing.css';
import CopyDayModal from './CopyDayModal';
import { useFoodEquivalents } from './useFoodEquivalents';
import { FoodEquivalentsConfigModal } from './FoodEquivalentsConfigModal';
import { useNutritionPlanEditor } from './useNutritionPlanEditor';
import { NutritionSyncReview } from './NutritionSyncReview';
import { NutritionPlannerMeals } from './NutritionPlannerMeals';
import NutritionPlannerPdfPreview from './NutritionPlannerPdfPreview';
import NutritionPlannerTemplateDialogs, { type NutritionTemplateAction } from './NutritionPlannerTemplateDialogs';
import { useNutritionMealEditor } from './useNutritionMealEditor';
import { useNutritionPlannerExport } from './useNutritionPlannerExport';

interface NutritionPlannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  atleta: Profile;
  initialValuation?: ValoracionAntropometrica | null;
  trainerProfile: Profile | null;
  showToast?: (msg: string, type: 'success' | 'error' | 'info') => void;
}

export const NutritionPlannerModal: React.FC<NutritionPlannerModalProps> = ({
  isOpen,
  onClose,
  atleta,
  initialValuation,
  trainerProfile,
  showToast,
}) => {
  const dialogRef = useModalA11y({ isOpen, onClose });
  const { plan, setPlan, activeDayKey, setActiveDayKey, loading, syncState, dirty, review, save, sync, resolvedValuation } =
    useNutritionPlanEditor(isOpen, atleta, trainerProfile?.id || '', initialValuation, showToast);
  const saving = syncState === 'syncing';
  const syncMessage = {
    idle: dirty ? 'Borrador guardado en este dispositivo' : plan.id ? 'Sincronizado con la nube' : 'Nuevo plan local',
    pending: 'Guardado en este dispositivo · Pendiente de sincronizar',
    syncing: 'Guardado en este dispositivo · Sincronizando…',
    conflict: 'Pendiente de sincronizar · Revisa los cambios de otro dispositivo',
    error: 'Guardado en este dispositivo · Pendiente de sincronizar',
    'storage-error': 'No se pudo guardar en este dispositivo. Reintenta antes de cerrar.',
  }[syncState];
  const [syncedValuationDate, setSyncedValuationDate] = useState<string | null>(
    initialValuation?.fecha || null
  );

  // Modales
  const [foodModalOpen, setFoodModalOpen] = useState<boolean>(false);
  const [activeMealIndex, setActiveMealIndex] = useState<number>(0);
  const [copyModalOpen, setCopyModalOpen] = useState<boolean>(false);
  const [showPdfView, setShowPdfView] = useState<boolean>(false);
  const [templateAction, setTemplateAction] = useState<NutritionTemplateAction | null>(null);
  const [openPanel, setOpenPanel] = useState<'macros' | 'tools' | null>(null);
  const controlsId = useId();
  const showMacrosSummary = openPanel === 'macros';
  const showPlannerTools = openPanel === 'tools';

  // Hook desacoplado de alimentos equivalentes
  const equivalentsHook = useFoodEquivalents();

  const handleSaveEquivalentsForFood = (foodKey: string, options: FoodEquivalentOption[]) => {
    setPlan((prev) => ({
      ...prev,
      datos_plan: {
        ...prev.datos_plan,
        equivalencias: {
          ...(prev.datos_plan.equivalencias || {}),
          [foodKey]: options,
        },
      },
    }));
    if (showToast) showToast('Equivalencias guardadas para este alimento', 'success');
  };

  // Alimentos únicos prescritos en el plan para la gestión de equivalentes
  const uniquePlanFoods = useMemo(() => {
    return equivalentsHook.isModalOpen ? getUniquePrescribedFoods(plan) : [];
  }, [plan, equivalentsHook.isModalOpen]);

  const configuredEquivalentsCount = useMemo(() => {
    const equivs = plan.datos_plan?.equivalencias || {};
    return Object.values(equivs).filter(
      (opts) => Array.isArray(opts) && opts.some((o) => o.activo !== false)
    ).length;
  }, [plan.datos_plan?.equivalencias]);

  const days = plan.datos_plan.days;
  const currentDay = days[activeDayKey] || Object.values(days)[0];
  const dayLabel = currentDay?.nombre || activeDayKey;
  const dayTotals = useMemo(() => Object.fromEntries(DAYS_OF_WEEK.map(({ key }) => [key, calculateDayTotals(days[key])])), [days]);
  const currentDayTotals = days[activeDayKey] ? dayTotals[activeDayKey] : calculateDayTotals(currentDay);
  const mealEditor = useNutritionMealEditor(plan, setPlan, activeDayKey, showToast);
  const { pdfScope, setPdfScope, pdfZoom, setPdfZoom, reportProps, exportPlan, operation, exportReport } =
    useNutritionPlannerExport({ plan, activeDayKey, dayLabel, athleteName: atleta.nombre, trainerProfile,
      valuation: resolvedValuation, showToast });
  const downloadingPdf = operation === 'pdf';
  const sharingWhatsapp = operation === 'whatsapp';

  const compliance = useMemo(() => {
    return calculateCompliance(currentDayTotals, {
      calorias: plan.target_calorias,
      proteinaGrams: plan.target_proteina_g,
      carbohidratosGrams: plan.target_carbohidratos_g,
      grasaGrams: plan.target_grasa_g,
    });
  }, [currentDayTotals, plan]);

  // Sincronizar macros manualmente con la última valoración antropométrica
  const handleSyncWithLatestValuation = async () => {
    try {
      const { data: latestVal, error } = await supabase
        .from('valoraciones_antropometricas')
        .select('*')
        .eq('cliente_id', atleta.id)
        .order('fecha', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error || !latestVal) {
        showToast?.('No se encontró ninguna valoración previa para este atleta', 'info');
        return;
      }

      const val = latestVal as ValoracionAntropometrica;
      const targetCal =
        val.target_calorias || (val as any).calorias_recomendadas || val.tdee || 2000;
      const targetProt =
        (val.macros as any)?.proteina?.grams || (val as any).proteina_g || 150;
      const targetCarb =
        (val.macros as any)?.carbohidratos?.grams || (val as any).carbohidratos_g || 200;
      const targetFat =
        (val.macros as any)?.grasa?.grams || (val as any).grasas_g || 60;

      const waterVal =
        val.agua_recomendada_l ||
        (val.peso ? calculateWaterRequirement(val.peso, val.frecuencia_entreno || '3-4').rangoStr : undefined);

      setPlan((prev) => ({
        ...prev,
        valoracion_id: val.id || prev.valoracion_id,
        target_calorias: targetCal,
        target_proteina_g: round1(targetProt),
        target_carbohidratos_g: round1(targetCarb),
        target_grasa_g: round1(targetFat),
        ajuste_calorico_pct: val.ajuste_calorico_pct || prev.ajuste_calorico_pct,
        objetivo: val.objetivo || prev.objetivo,
        datos_plan: {
          ...prev.datos_plan,
          ...(waterVal ? { aguaRecomendada: waterVal } : {}),
        },
      }));
      setSyncedValuationDate(val.fecha);
      showToast?.(`Macros sincronizados con valoración del ${val.fecha}`, 'success');
    } catch (err: any) {
      console.error('Error al sincronizar con valoración:', err);
      showToast?.('Error al conectar con la base de datos', 'error');
    }
  };

  const handleOpenFoodModal = (mealIndex: number) => {
    setActiveMealIndex(mealIndex);
    setFoodModalOpen(true);
  };

  // Copiar comidas de un día a otros días
  const handleConfirmCopyDays = (targetDays: DayOfWeek[]) => {
    setPlan((prev) => copyNutritionDay(prev, activeDayKey, targetDays));
    if (targetDays.length > 0) {
      setActiveDayKey(targetDays[0]);
    }
    const formattedTargets = targetDays
      .map((d) => DAYS_OF_WEEK.find((x) => x.key === d)?.label || d)
      .join(', ');
    const sourceLabel = DAYS_OF_WEEK.find((x) => x.key === activeDayKey)?.label || activeDayKey;
    showToast?.(`✅ Menú de ${sourceLabel} copiado a ${formattedTargets}`, 'success');
  };

  if (!isOpen) return null;

  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- backdrop de modal
    <div
      className="nutrition-modal-backdrop"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="nutrition-modal-window" ref={dialogRef} role="dialog" aria-modal="true" aria-label={`Plan nutricional de ${atleta.nombre}`} tabIndex={-1}>
        <header className="nutrition-header-container">
          <div className="nutrition-header-top-row1">
            <div className="nutrition-planner-heading">
              <h2>NUTRICIÓN &amp; DIETAS</h2>
              <p>Atleta: <strong>{atleta.nombre}</strong>{loading && <span role="status"> · Cargando…</span>}</p>
            </div>
            <button type="button" onClick={onClose} className="nutrition-planner-close" aria-label="Cerrar plan nutricional">✕</button>
          </div>
        </header>

        <div className="nutrition-modal-content-area" {...(loading || saving ? { inert: '' } : {})}>
          <div className="nutrition-header-top">
            <div className="nutrition-planner-quick-actions">
              <button
                type="button"
                onClick={() => setOpenPanel(showMacrosSummary ? null : "macros")}
                aria-expanded={showMacrosSummary}
                aria-controls={showMacrosSummary ? controlsId + "-macros" : undefined}
              >
                Metas <strong>{currentDayTotals.calorias} / {plan.target_calorias} kcal</strong>
                <span aria-hidden="true"> {showMacrosSummary ? '▴' : '▾'}</span>
              </button>
              <button
                type="button"
                onClick={() => setOpenPanel(showPlannerTools ? null : "tools")}
                aria-expanded={showPlannerTools}
                aria-controls={showPlannerTools ? controlsId + "-tools" : undefined}
              >
                Herramientas <span aria-hidden="true">{showPlannerTools ? '▴' : '▾'}</span>
              </button>
            </div>

            {showMacrosSummary && (
            <div className="nutrition-macro-grid" id={controlsId + "-macros"}>
              {/* CALORÍAS */}
              <div className="nutrition-macro-calorias-col">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{ color: 'rgba(255,255,255,0.7)', fontWeight: 700 }}>🔥 CALORÍAS</span>
                    <span style={{ fontSize: '12px', color: '#a4b0a8' }}>
                      ({compliance.caloriasDiff > 0 ? `+${compliance.caloriasDiff}` : compliance.caloriasDiff} kcal)
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontWeight: 800, color: compliance.status === 'optimo' ? '#10b981' : compliance.status === 'deficit' ? '#91b6a1' : '#f59e0b' }}>
                      {currentDayTotals.calorias} / {plan.target_calorias} kcal ({compliance.caloriasPct}%)
                    </span>
                  </div>
                </div>
                <div style={{ width: '100%', height: '4px', background: 'rgba(255,255,255,0.1)', borderRadius: '2px', marginTop: '4px', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${Math.min(100, compliance.caloriasPct)}%`,
                      height: '100%',
                      background: compliance.status === 'optimo' ? '#10b981' : compliance.status === 'deficit' ? '#91b6a1' : '#f59e0b',
                      borderRadius: '2px',
                      transition: 'width 0.3s ease',
                    }}
                  />
                </div>
              </div>

              {/* PROTEÍNAS */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                  <span style={{ color: '#3b82f6', fontWeight: 700 }}>🥩 PROT</span>
                  <span style={{ fontWeight: 800, color: '#3b82f6' }}>
                    {currentDayTotals.proteina} / {plan.target_proteina_g}g ({compliance.proteinaPct}%)
                  </span>
                </div>
                <div style={{ width: '100%', height: '4px', background: 'rgba(255,255,255,0.1)', borderRadius: '2px', marginTop: '4px', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${Math.min(100, compliance.proteinaPct)}%`,
                      height: '100%',
                      background: '#3b82f6',
                      borderRadius: '2px',
                      transition: 'width 0.3s ease',
                    }}
                  />
                </div>
              </div>

              {/* CARBOHIDRATOS */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                  <span style={{ color: '#10b981', fontWeight: 700 }}>🍚 CARB</span>
                  <span style={{ fontWeight: 800, color: '#10b981' }}>
                    {currentDayTotals.carbohidratos} / {plan.target_carbohidratos_g}g ({compliance.carbohidratosPct}%)
                  </span>
                </div>
                <div style={{ width: '100%', height: '4px', background: 'rgba(255,255,255,0.1)', borderRadius: '2px', marginTop: '4px', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${Math.min(100, compliance.carbohidratosPct)}%`,
                      height: '100%',
                      background: '#10b981',
                      borderRadius: '2px',
                      transition: 'width 0.3s ease',
                    }}
                  />
                </div>
              </div>

              {/* GRASAS */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                  <span style={{ color: '#f59e0b', fontWeight: 700 }}>🥑 GRAS</span>
                  <span style={{ fontWeight: 800, color: '#f59e0b' }}>
                    {currentDayTotals.grasa} / {plan.target_grasa_g}g ({compliance.grasaPct}%)
                  </span>
                </div>
                <div style={{ width: '100%', height: '4px', background: 'rgba(255,255,255,0.1)', borderRadius: '2px', marginTop: '4px', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${Math.min(100, compliance.grasaPct)}%`,
                      height: '100%',
                      background: '#f59e0b',
                      borderRadius: '2px',
                      transition: 'width 0.3s ease',
                    }}
                  />
                </div>
              </div>
            </div>
            )}

            {showPlannerTools && (
              <div className="nutrition-planner-tools" id={controlsId + "-tools"}>
                {(syncedValuationDate || resolvedValuation?.fecha) && (
                  <span
                    style={{
                      fontSize: '12px',
                      background: 'rgba(16, 185, 129, 0.15)',
                      border: '1px solid rgba(16, 185, 129, 0.4)',
                      color: '#34d399',
                      padding: '2px 8px',
                      borderRadius: '12px',
                    }}
                    title={`Macros cargados desde la valoración antropométrica del ${syncedValuationDate || resolvedValuation?.fecha}`}
                  >
                    🎯 Valoración Antropométrica ({syncedValuationDate || resolvedValuation?.fecha})
                  </span>
                )}
                {plan.valoracion_id && !(syncedValuationDate || resolvedValuation?.fecha) && (
                  <span
                    style={{
                      fontSize: '12px',
                      background: 'rgba(168, 85, 247, 0.2)',
                      border: '1px solid rgba(168, 85, 247, 0.5)',
                      color: '#c084fc',
                      padding: '2px 8px',
                      borderRadius: '12px',
                    }}
                  >
                    📐 Antropometría ({plan.objetivo})
                  </span>
                )}
            <div className="nutrition-header-actions">
              <button
                type="button"
                onClick={handleSyncWithLatestValuation}
                title="Sincronizar calorías y macros objetivo desde la última valoración antropométrica"
                className="nutrition-header-action-btn"
                style={{
                  background: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.15)',
                  color: 'rgba(255, 255, 255, 0.85)',
                  borderRadius: '8px',
                  padding: '6px 12px',
                  fontSize: '12px',
                  cursor: 'pointer',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <span className="nutrition-btn-label-desktop">🔄 Sincronizar Valoración</span>
                <span className="nutrition-btn-label-mobile">🔄 Sincronizar</span>
              </button>
              <button
                type="button"
                onClick={() => setTemplateAction({ kind: 'save-diet' })}
                title="Guardar esta dieta completa como plantilla reusable"
                className="nutrition-header-action-btn nutrition-header-btn-template"
              >
                <span className="nutrition-btn-label-desktop">💾 Guardar Plantilla</span>
                <span className="nutrition-btn-label-mobile">💾 Guardar</span>
              </button>
              <button
                type="button"
                onClick={() => setTemplateAction({ kind: 'load-diet' })}
                title="Cargar una plantilla de dieta para este atleta"
                className="nutrition-header-action-btn nutrition-header-btn-template"
              >
                <span className="nutrition-btn-label-desktop">📂 Cargar Plantilla</span>
                <span className="nutrition-btn-label-mobile">📂 Cargar</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const initialFood = getUniquePrescribedFoods(plan)[0];
                  if (initialFood) {
                    equivalentsHook.openEquivalentsModal(initialFood, plan.datos_plan?.equivalencias);
                  } else {
                    showToast?.('Agrega alimentos al plan primero para configurar sus equivalentes.', 'info');
                  }
                }}
                title="Configurar opciones de intercambio y equivalentes de alimentos para el PDF"
                className="nutrition-header-action-btn"
                style={{
                  background: configuredEquivalentsCount > 0 ? 'rgba(145, 182, 161, 0.18)' : 'rgba(255, 255, 255, 0.05)',
                  border: configuredEquivalentsCount > 0 ? '1px solid #91b6a1' : '1px solid rgba(255, 255, 255, 0.15)',
                  color: configuredEquivalentsCount > 0 ? '#91b6a1' : 'rgba(255, 255, 255, 0.85)',
                  borderRadius: '8px',
                  padding: '6px 12px',
                  fontSize: '12px',
                  cursor: 'pointer',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <span className="nutrition-btn-label-desktop">🔄 Alimentos Equivalentes</span>
                <span className="nutrition-btn-label-mobile">🔄 Equiv.</span>
                {configuredEquivalentsCount > 0 ? (
                  <span
                    className="nutrition-equiv-badge"
                    style={{
                      background: '#91b6a1',
                      color: '#000',
                      borderRadius: '10px',
                      padding: '1px 5px',
                      fontSize: '12px',
                      fontWeight: 800,
                    }}
                  >
                    {configuredEquivalentsCount}
                  </span>
                ) : (
                  <span className="nutrition-equiv-badge" style={{ fontSize: '12px', color: '#a4b0a8' }}>(0)</span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setShowPdfView(!showPdfView)}
                className="nutrition-header-action-btn"
                style={{
                  background: showPdfView ? 'rgba(145, 182, 161, 0.2)' : 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(145, 182, 161, 0.3)',
                  color: '#91b6a1',
                  borderRadius: '8px',
                  padding: '6px 12px',
                  fontSize: '12px',
                  cursor: 'pointer',
                  fontWeight: 600,
                }}
              >
                <span className="nutrition-btn-label-desktop">{showPdfView ? '✏️ Modo Editor' : '👁️ Vista Previa PDF'}</span>
                <span className="nutrition-btn-label-mobile">{showPdfView ? '✏️ Editor' : '👁️ PDF'}</span>
              </button>
            </div>
              </div>
            )}
          </div>

        {/* PESTAÑAS DE DÍAS Y BOTÓN COPIAR DÍA */}
        <div
          className="nutrition-days-bar"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '10px 16px',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
            background: 'rgba(0, 0, 0, 0.25)',
          }}
        >
          <div className="nutrition-days-scroll" style={{ display: 'flex', gap: '6px', overflowX: 'auto' }}>
            {DAYS_OF_WEEK.map((d) => {
              const isActive = activeDayKey === d.key;
              const dTotals = dayTotals[d.key];
              return (
                <button
                  key={d.key}
                  type="button"
                  onClick={() => setActiveDayKey(d.key)}
                  className="nutrition-day-tab-btn"
                  style={{
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: isActive ? '1px solid #91b6a1' : '1px solid rgba(255, 255, 255, 0.1)',
                    background: isActive ? 'rgba(145, 182, 161, 0.15)' : 'rgba(255, 255, 255, 0.02)',
                    color: isActive ? '#91b6a1' : 'rgba(255, 255, 255, 0.7)',
                    fontSize: '12px',
                    fontWeight: 700,
                    fontFamily: "'Inter', sans-serif",
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '2px',
                    minWidth: '58px',
                    flexShrink: 0,
                  }}
                >
                  <span>{d.label}</span>
                  <span style={{ fontSize: '12px', fontWeight: 400, opacity: 0.8 }}>
                    {dTotals.calorias > 0 ? `${dTotals.calorias} kcal` : '—'}
                  </span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setCopyModalOpen(true)}
            className="nutrition-copy-day-btn"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              background: 'rgba(145, 182, 161, 0.1)',
              border: '1px solid rgba(145, 182, 161, 0.35)',
              color: '#91b6a1',
              borderRadius: '8px',
              padding: '8px 14px',
              fontSize: '12px',
              fontWeight: 700,
              fontFamily: "'Inter', sans-serif",
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            <span className="nutrition-btn-label-desktop">📋 COPIAR ESTE DÍA A...</span>
            <span className="nutrition-btn-label-mobile">📋 Copiar</span>
          </button>
        </div>

        {/* CONTENIDO SCROLLEABLE: LISTADO DE COMIDAS O VISTA PREVIA PDF */}
        <div className="nutrition-editor-body">
          {review && <NutritionSyncReview id={controlsId + '-sync'} key={review.remote.updated_at || review.remote.id} conflicts={review.conflicts}
            onResolve={choices => void sync(choices, review.remote)} />}
          {showPdfView ? (
            <NutritionPlannerPdfPreview
              pdfScope={pdfScope} setPdfScope={setPdfScope}
              pdfZoom={pdfZoom} setPdfZoom={setPdfZoom}
              dayLabel={dayLabel} reportProps={reportProps}
              onChangeEquivalences={include => setPlan(previous => ({
                ...previous, datos_plan: { ...previous.datos_plan, incluirEquivalenciasPdf: include },
              }))}
            />
          ) : (
            <NutritionPlannerMeals currentDay={currentDay} dayCalories={currentDayTotals.calorias}
              recommendations={plan.recomendaciones || ''} equivalences={plan.datos_plan.equivalencias}
              actions={mealEditor} onOpenFood={handleOpenFoodModal}
              onSaveRecipe={meal => setTemplateAction({ kind: 'save-meal', meal })}
              onLoadRecipe={mealIndex => setTemplateAction({ kind: 'load-meal', mealIndex })}
              onConfigureEquivalents={food => equivalentsHook.openEquivalentsModal(food, plan.datos_plan.equivalencias)}
              onUpdateRecommendations={recomendaciones => setPlan(previous => ({ ...previous, recomendaciones }))}
            />
          )}
        </div>
        </div>

        {exportReport && (
          <div aria-hidden="true" style={{
            position: 'fixed', left: 0, top: 0, width: '794px', opacity: 0, pointerEvents: 'none', zIndex: -9999,
          }}>
            {exportReport}
          </div>
        )}

        {/* FOOTER DE ACCIONES */}
        <div className="nutrition-footer-bar">
          <div className="nutrition-save-status">
            <span role="status" aria-live="polite">{syncMessage}</span>
            {(syncState === 'error' || syncState === 'pending') && (
              <button className="btn btn-ghost" type="button" onClick={() => void sync()}>Reintentar sincronización</button>
            )}
            {review && (
              <button className="btn btn-ghost" type="button" onClick={() => {
                const panel = document.getElementById(controlsId + '-sync');
                panel?.focus({ preventScroll: true });
                panel?.scrollIntoView({ block: 'start' });
              }}>Revisar cambios</button>
            )}
          </div>

          <div className="nutrition-footer-actions">
            <button
              type="button"
              onClick={() => void exportPlan('whatsapp')}
              disabled={operation !== null}
              className="nutrition-footer-btn-whatsapp"
              title="Compartir día actual con el archivo PDF por WhatsApp"
              style={{
                cursor: sharingWhatsapp ? 'wait' : 'pointer',
                opacity: sharingWhatsapp ? 0.7 : 1,
              }}
            >
              {sharingWhatsapp ? 'Preparando...' : '📲 WhatsApp'}
            </button>
            <button
              type="button"
              onClick={() => void exportPlan('pdf')}
              disabled={operation !== null}
              className="nutrition-footer-btn-pdf"
              title={pdfScope === 'all' ? 'Descargar PDF de la semana completa' : `Descargar PDF de ${currentDay?.nombre || activeDayKey}`}
              style={{
                cursor: downloadingPdf ? 'wait' : 'pointer',
              }}
            >
              {downloadingPdf ? 'Generando...' : (pdfScope === 'all' ? '📄 PDF (Semana)' : '📄 PDF')}
            </button>
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving || loading || Boolean(review)}
              className="nutrition-footer-btn-save"
              style={{
                cursor: saving ? 'wait' : 'pointer',
              }}
            >
              {saving ? 'GUARDANDO...' : '💾 GUARDAR PLAN'}
            </button>
          </div>
        </div>
      </div>

      {/* MODAL SELECTOR DE ALIMENTOS */}
      <FoodSelectorModal
        isOpen={foodModalOpen}
        onClose={() => setFoodModalOpen(false)}
        sharedCatalog={trainerProfile?.rol === 'entrenador' || trainerProfile?.rol === 'admin'}
        personalOwnerId={trainerProfile?.id}
        mealName={currentDay?.meals[activeMealIndex]?.nombre || 'Comida'}
        onAddFood={food => mealEditor.handleAddFoodToMeal(activeMealIndex, food)}
      />

      {/* MODAL COPIAR DÍA */}
      <CopyDayModal
        isOpen={copyModalOpen}
        onClose={() => setCopyModalOpen(false)}
        sourceDayKey={activeDayKey}
        sourceDayLabel={currentDay?.nombre || activeDayKey}
        onConfirmCopy={handleConfirmCopyDays}
      />

      {templateAction && (
        <NutritionPlannerTemplateDialogs action={templateAction} plan={plan} setPlan={setPlan}
          activeDayKey={activeDayKey} trainerId={trainerProfile?.id || 'default'}
          onClose={() => setTemplateAction(null)} showToast={showToast}
        />
      )}

      {/* MODAL CONFIGURACIÓN DE ALIMENTOS EQUIVALENTES */}
      <FoodEquivalentsConfigModal
        isOpen={equivalentsHook.isModalOpen}
        onClose={equivalentsHook.closeEquivalentsModal}
        targetFood={equivalentsHook.targetFood}
        equivalents={equivalentsHook.currentEquivalents}
        onToggleActive={equivalentsHook.toggleOptionActive}
        onToggleAllActive={equivalentsHook.toggleAllActive}
        onUpdateQuantity={equivalentsHook.updateOptionQuantity}
        onRemoveOption={equivalentsHook.removeOption}
        onAddCustomOption={equivalentsHook.addCustomOption}
        onAddOption={equivalentsHook.addOptionDirect}
        onResetToAutomatic={equivalentsHook.resetToAutomatic}
        onSave={handleSaveEquivalentsForFood}
        planFoods={uniquePlanFoods}
        savedEquivalencias={plan.datos_plan?.equivalencias}
        onSelectFood={(food, prevKey, prevOptions) => {
          let updatedEquivalencias = plan.datos_plan?.equivalencias || {};
          if (prevKey && prevOptions) {
            updatedEquivalencias = {
              ...updatedEquivalencias,
              [prevKey]: prevOptions,
            };
            handleSaveEquivalentsForFood(prevKey, prevOptions);
          } else if (equivalentsHook.targetFood) {
            const currentKey = normalizeFoodSearchText(equivalentsHook.targetFood.nombre);
            updatedEquivalencias = {
              ...updatedEquivalencias,
              [currentKey]: equivalentsHook.currentEquivalents,
            };
            handleSaveEquivalentsForFood(currentKey, equivalentsHook.currentEquivalents);
          }
          equivalentsHook.openEquivalentsModal(food, updatedEquivalencias);
        }}
      />
    </div>
  );
};

export default NutritionPlannerModal;
