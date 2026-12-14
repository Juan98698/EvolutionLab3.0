import { useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { calculateWaterRequirement } from '../../lib/anthropometryEngine';
import type { Profile, ValoracionAntropometrica } from '../../types/database.types';
import type { DayOfWeek, NutritionPlan } from '../../types/nutrition.types';
import NutritionReportPDF from './NutritionReportPDF';

interface NutritionPlannerExportOptions {
  plan: NutritionPlan;
  activeDayKey: DayOfWeek;
  dayLabel: string;
  athleteName: string;
  trainerProfile: Profile | null;
  valuation?: ValoracionAntropometrica | null;
  showToast?: (message: string, type: 'success' | 'error' | 'info') => void;
}

const pdfElementId = 'nutrition-pdf-content';

export function useNutritionPlannerExport({
  plan, activeDayKey, dayLabel, athleteName, trainerProfile, valuation, showToast,
}: NutritionPlannerExportOptions) {
  const [pdfScope, setPdfScope] = useState<'all' | 'current'>('all');
  const [pdfZoom, setPdfZoom] = useState(() => typeof window !== 'undefined' && window.innerWidth <= 768
    ? Math.min(1, Math.max(0.4, (window.innerWidth - 32) / 794))
    : 1);
  const [operation, setOperation] = useState<'pdf' | 'whatsapp' | null>(null);
  const running = useRef(false);
  const [exportReport, setExportReport] = useState<ReactNode>(null);

  const reportProps = {
    plan, atletaNombre: athleteName, trainerProfile,
    activeDayKey: pdfScope === 'all' ? 'todos' as const : activeDayKey,
    aguaRecomendada: plan.datos_plan.aguaRecomendada || valuation?.agua_recomendada_l
      || (valuation?.peso ? calculateWaterRequirement(valuation.peso, valuation.frecuencia_entreno || '3-4').rangoStr : undefined),
  };

  async function exportPlan(kind: 'pdf' | 'whatsapp') {
    if (running.current) return;
    running.current = true;
    setOperation(kind);
    try {
      const suffix = pdfScope === 'all' ? (kind === 'pdf' ? 'Semana_Completa' : 'Semanal') : dayLabel;
      const filename = `Plan_Nutricional_${athleteName.replace(/\s+/g, '_')}_${suffix}.pdf`;
      const exportTools = kind === 'pdf'
        ? await import('../../lib/nutritionPdf')
        : await import('../../lib/nutritionWhatsapp');

      // The PDF renderer reads layout from the DOM. Mount the selected report before capturing it.
      flushSync(() => setExportReport(<NutritionReportPDF id={pdfElementId} {...reportProps} />));
      if ('generateNutritionPDF' in exportTools) {
        await exportTools.generateNutritionPDF(pdfElementId, filename);
        showToast?.('📄 PDF descargado correctamente.', 'success');
      } else {
        const result = await exportTools.sharePlanWithPdfViaWhatsapp({
          plan, dayKey: activeDayKey, atletaNombre: athleteName, trainerNombre: trainerProfile?.nombre,
          pdfElementId, fileName: filename,
        });
        if (result.cancelled) return;
        if (result.sharedNative) showToast?.('📲 Menú de compartir abierto con el archivo PDF adjunto.', 'success');
        else showToast?.('📄 PDF descargado y abriendo WhatsApp con el resumen...', 'info');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const action = kind === 'pdf' ? 'generar PDF' : 'compartir plan';
      showToast?.(`Error al ${action}: ${message}`, 'error');
    } finally {
      setExportReport(null);
      setOperation(null);
      running.current = false;
    }
  }

  return { pdfScope, setPdfScope, pdfZoom, setPdfZoom, reportProps, exportPlan, operation, exportReport };
}
