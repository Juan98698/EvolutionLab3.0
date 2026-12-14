import { useRef, type ComponentProps, type Dispatch, type SetStateAction, type TouchEvent } from 'react';
import NutritionReportPDF from './NutritionReportPDF';

interface Props {
  pdfScope: 'all' | 'current';
  setPdfScope: (scope: 'all' | 'current') => void;
  dayLabel: string;
  pdfZoom: number;
  setPdfZoom: Dispatch<SetStateAction<number>>;
  reportProps: ComponentProps<typeof NutritionReportPDF>;
  onChangeEquivalences: (include: boolean) => void;
}

export default function NutritionPlannerPdfPreview({
  pdfScope, setPdfScope, dayLabel, pdfZoom, setPdfZoom, reportProps, onChangeEquivalences,
}: Props) {
  const touchStartDistRef = useRef<number | null>(null);
  const touchStartZoomRef = useRef<number>(1);

  const handleZoomIn = () => setPdfZoom((prev) => Math.min(1.6, Math.round((prev + 0.1) * 10) / 10));
  const handleZoomOut = () => setPdfZoom((prev) => Math.max(0.35, Math.round((prev - 0.1) * 10) / 10));
  const handleZoomReset = () => setPdfZoom(1);
  const handleZoomFit = () => {
    if (typeof window !== 'undefined') {
      const containerWidth = window.innerWidth <= 768 ? window.innerWidth - 32 : 794;
      const fitZoom = Math.min(1.2, Math.max(0.35, containerWidth / 794));
      setPdfZoom(Math.round(fitZoom * 100) / 100);
    }
  };

  const handleTouchStart = (e: TouchEvent) => {
    if (e.touches.length === 2) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      touchStartDistRef.current = dist;
      touchStartZoomRef.current = pdfZoom;
    }
  };

  const handleTouchMove = (e: TouchEvent) => {
    if (e.touches.length === 2 && touchStartDistRef.current !== null) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      const factor = dist / touchStartDistRef.current;
      const newZoom = Math.min(1.6, Math.max(0.35, touchStartZoomRef.current * factor));
      setPdfZoom(Math.round(newZoom * 100) / 100);
    }
  };

  const handleTouchEnd = () => {
    touchStartDistRef.current = null;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' }}>
      {/* SELECTOR DE ALCANCE DEL PDF: SEMANA COMPLETA VS DÍA ACTUAL */}
      <div className="nutrition-pdf-toolbar">
        <div className="nutrition-pdf-scope-row" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '12px', color: 'rgba(255, 255, 255, 0.7)', fontWeight: 600 }}>
            Alcance:
          </span>
          <div style={{ display: 'inline-flex', gap: '4px' }}>
            <button
              type="button"
              onClick={() => setPdfScope('all')}
              style={{
                padding: '5px 12px',
                borderRadius: '6px',
                border: 'none',
                background: pdfScope === 'all' ? 'var(--theme-primary, #91b6a1)' : 'rgba(255, 255, 255, 0.05)',
                color: pdfScope === 'all' ? '#000000' : 'rgba(255, 255, 255, 0.8)',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
                fontFamily: "'Inter', sans-serif",
              }}
            >
              📅 Plan Completo (Semana)
            </button>
            <button
              type="button"
              onClick={() => setPdfScope('current')}
              style={{
                padding: '5px 12px',
                borderRadius: '6px',
                border: 'none',
                background: pdfScope === 'current' ? 'var(--theme-primary, #91b6a1)' : 'rgba(255, 255, 255, 0.05)',
                color: pdfScope === 'current' ? '#000000' : 'rgba(255, 255, 255, 0.8)',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
                fontFamily: "'Inter', sans-serif",
              }}
            >
              🔍 Solo {dayLabel}
            </button>
          </div>

          {/* TOGGLE TABLA DE EQUIVALENCIAS EN PDF */}
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '12px',
              color: 'rgba(255, 255, 255, 0.85)',
              cursor: 'pointer',
              userSelect: 'none',
              background: 'rgba(145, 182, 161, 0.08)',
              padding: '4px 10px',
              borderRadius: '6px',
              border: '1px solid rgba(145, 182, 161, 0.2)',
            }}
          >
            <input
              type="checkbox"
              checked={reportProps.plan.datos_plan.incluirEquivalenciasPdf !== false}
              onChange={event => onChangeEquivalences(event.target.checked)}
              style={{ cursor: 'pointer' }}
            />
            <span>🔄 Guía de Equivalencias</span>
          </label>
        </div>

        {/* CONTROLES DE ZOOM PARA MÓVIL Y ESCRITORIO */}
        <div className="nutrition-pdf-zoom-group">
          <span style={{ fontSize: '12px', color: '#a4b0a8', marginRight: '2px' }}>
            Zoom:
          </span>
          <button
            type="button"
            onClick={handleZoomOut}
            className="nutrition-pdf-zoom-btn"
            title="Alejar vista previa"
            aria-label="Alejar vista previa"
          >
            🔍➖
          </button>
          <span
            style={{
              fontSize: '12px',
              fontWeight: 700,
              color: '#91b6a1',
              minWidth: '38px',
              textAlign: 'center',
              fontFamily: "'Inter', monospace",
            }}
          >
            {Math.round(pdfZoom * 100)}%
          </span>
          <button
            type="button"
            onClick={handleZoomIn}
            className="nutrition-pdf-zoom-btn"
            title="Acercar vista previa"
            aria-label="Acercar vista previa"
          >
            🔍➕
          </button>
          <button
            type="button"
            onClick={handleZoomFit}
            className="nutrition-pdf-zoom-btn"
            title="Ajustar al ancho disponible"
          >
            📐 Ajustar
          </button>
          <button
            type="button"
            onClick={handleZoomReset}
            className="nutrition-pdf-zoom-btn"
            title="Restablecer tamaño original (100%)"
          >
            100%
          </button>
        </div>
      </div>

      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{
          display: 'flex',
          justifyContent: 'center',
          width: '100%',
          overflowX: 'auto',
          overflowY: 'hidden',
          WebkitOverflowScrolling: 'touch',
          paddingBottom: '24px',
          touchAction: 'pan-x pan-y pinch-zoom',
        }}
      >
        <div
          style={{
            width: `${794 * pdfZoom}px`,
            display: 'flex',
            justifyContent: 'center',
            transformOrigin: 'top center',
            transition: 'width 0.15s ease-out',
          }}
        >
          <div
            style={{
              transform: `scale(${pdfZoom})`,
              transformOrigin: 'top center',
              width: '794px',
              boxShadow: 'none',
              borderRadius: '4px',
            }}
          >
            <NutritionReportPDF id="nutrition-pdf-preview" {...reportProps} />
          </div>
        </div>
      </div>
    </div>
  );
}
