import { supabase } from '../../lib/supabaseClient';
import { persistPlanSnapshot } from '../../lib/planCache';
import { recalculatePlanWeights } from '../../lib/periodizationEngine';
import type { PeriodizationConfig, PlanData } from '../../types/database.types';
import { InitialPeriodizationEvaluation } from './InitialPeriodizationEvaluation';
import { useModalA11y } from '../../hooks/useModalA11y';

interface AthletePeriodizationDialogProps {
  plan: PlanData;
  athleteId: string;
  onSaved: (plan: PlanData) => void;
  onCancel: () => void;
  showToast: (message: string, type: 'success' | 'error') => void;
}

export default function AthletePeriodizationDialog({ plan, athleteId, onSaved, onCancel, showToast }: AthletePeriodizationDialogProps) {
  const dialogRef = useModalA11y<HTMLDivElement>({ isOpen: true, onClose: onCancel });

  const saveDiagnostic = async (config: PeriodizationConfig) => {
    try {
      const updatedPlan = {
        ...plan,
        trainingDays: recalculatePlanWeights(
          plan.trainingDays || [],
          config.marcas_1rm || {},
          config.formula_preferida,
          config.redondeo_peso,
        ),
        periodizationConfig: config,
      };

      const { error } = await supabase
        .from('planes')
        .update({ datos_plan: updatedPlan })
        .eq('cliente_id', athleteId)
        .eq('activo', true);
      if (error) throw error;

      onSaved(updatedPlan);
      persistPlanSnapshot(updatedPlan, athleteId);
      showToast('¡Diagnóstico inicial guardado y calibrado con éxito! 💪', 'success');
    } catch (error) {
      const detail = error instanceof Error || (typeof error === 'object' && error && 'message' in error)
        ? String(error.message)
        : String(error);
      console.error('Error saving periodization diagnostic:', error);
      showToast('Error al guardar el diagnóstico: ' + detail, 'error');
    }
  };

  return (
    <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Diagnóstico inicial de fuerza" style={{
      position: 'fixed',
      inset: 0,
      display: 'flex',
      justifyContent: 'center',
      alignItems: 'flex-start',
      background: 'rgba(0,0,0,0.85)',
      backdropFilter: 'none',
      zIndex: 999999,
      padding: '20px 10px 100px 10px',
      boxSizing: 'border-box',
      overflowY: 'auto',
    }}>
      <InitialPeriodizationEvaluation plan={plan} onSave={saveDiagnostic} onCancel={onCancel} />
    </div>
  );
}
