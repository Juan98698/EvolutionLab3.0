import React, { useState, useEffect, useMemo, useRef } from 'react';
import { supabase } from '../../../lib/supabaseClient';
import { Profile } from '../../../types/database.types';
import { useModalA11y } from '../../../hooks/useModalA11y';

interface EvolutionModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedAthleteForEvolution: Profile | null;
  initialExercise?: string;
  trainerSubscription: { plan: string; estado: string; expira_at: string | null } | null;
  profile: Profile | null;
  showToast: (msg: string, type: 'success' | 'error' | 'info') => void;
}

const EvolutionModal: React.FC<EvolutionModalProps> = ({
  isOpen,
  onClose,
  selectedAthleteForEvolution,
  initialExercise,
  trainerSubscription,
  profile,
  showToast
}) => {
  const [evolutionExercises, setEvolutionExercises] = useState<string[]>([]);
  const [selectedEvolutionExercise, setSelectedEvolutionExercise] = useState<string>('all');
  const [evolutionHistoryData, setEvolutionHistoryData] = useState<any[]>([]);
  const [evolutionSessions, setEvolutionSessions] = useState<any[]>([]);
  const [loadingEvolution, setLoadingEvolution] = useState<boolean>(false);
  const [pdfDateRange, setPdfDateRange] = useState<'30' | '60' | '90' | 'custom'>('30');
  const [pdfStartDate, setPdfStartDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().split('T')[0];
  });
  const [pdfEndDate, setPdfEndDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [pdfFeedbackText, setPdfFeedbackText] = useState<string>('');
  const [isGeneratingPdf, setIsGeneratingPdf] = useState<boolean>(false);

  const pdfReportRef = useRef<HTMLDivElement>(null);
  const athleteId = selectedAthleteForEvolution?.id;
  const requestedExercise = initialExercise?.trim();

  useEffect(() => {
    if (isOpen && athleteId) {
      const controller = new AbortController();
      const loadEvolutionData = async () => {
        setEvolutionExercises([]);
        setSelectedEvolutionExercise(requestedExercise || 'all');
        setEvolutionHistoryData([]);
        setEvolutionSessions([]);
        setPdfFeedbackText('');
        setLoadingEvolution(true);

        try {
          const { data, error } = await supabase
            .from('sesiones_historial')
            .select(`
              id,
              fecha,
              notas_generales,
              express_mode,
              express_blocks,
              sesiones_ejercicios(*)
            `)
            .eq('cliente_id', athleteId)
            .order('fecha', { ascending: true })
            .abortSignal(controller.signal);

          if (controller.signal.aborted) return;
          if (error) throw error;
          setEvolutionSessions(data || []);

          const uniqueEx = new Set<string>();
          const rows: any[] = [];

          data?.forEach((sesion: any) => {
            const ejercicios = sesion.sesiones_ejercicios || [];
            ejercicios.forEach((ej: any) => {
              if (ej.nombre_ejercicio) {
                uniqueEx.add(ej.nombre_ejercicio.trim());
                
                const repsArray = Array.isArray(ej.series_reps) ? ej.series_reps : [];
                rows.push({
                  fecha: sesion.fecha,
                  ejercicio: ej.nombre_ejercicio.trim(),
                  peso: ej.peso,
                  reps: repsArray.join('-'),
                  volumen: ej.volumen,
                  rm: ej.rm_estimado,
                  rpe: ej.rpe_rir
                });
              }
            });
          });

          const exerciseList = Array.from(uniqueEx).sort();
          setEvolutionExercises(exerciseList);
          setEvolutionHistoryData(rows);

          if (!requestedExercise && exerciseList.length > 0) {
            setSelectedEvolutionExercise(exerciseList[0]);
          }
        } catch (err: any) {
          if (controller.signal.aborted) return;
          console.error('Error al cargar evolución:', err);
          showToast('Error al cargar datos de evolución: ' + err.message, 'error');
        } finally {
          if (!controller.signal.aborted) setLoadingEvolution(false);
        }
      };

      void loadEvolutionData();
      return () => controller.abort();
    }
    return undefined;
  }, [isOpen, athleteId, requestedExercise, showToast]);

  const chartPoints = useMemo(() => {
    if (selectedEvolutionExercise === 'all' || !selectedEvolutionExercise) return [];
    return evolutionHistoryData.filter(d => d.ejercicio === selectedEvolutionExercise);
  }, [evolutionHistoryData, selectedEvolutionExercise]);

  const svgDimensions = { width: 520, height: 200, padding: 30 };

  const svgElements = useMemo(() => {
    if (chartPoints.length === 0) return { pathRm: '', pathVol: '', points: [], minRm: 0, maxRm: 0, minVol: 0, maxVol: 0 };

    const rms = chartPoints.map(p => p.rm);
    const vols = chartPoints.map(p => p.volumen);

    const minRm = Math.min(...rms) * 0.9;
    const maxRm = Math.max(...rms) * 1.1;
    const rmDiff = (maxRm - minRm) || 1;

    const minVol = Math.min(...vols) * 0.9;
    const maxVol = Math.max(...vols) * 1.1;
    const volDiff = (maxVol - minVol) || 1;

    const points: any[] = [];
    const width = svgDimensions.width;
    const height = svgDimensions.height;
    const padding = svgDimensions.padding;

    const pointsRm = chartPoints.map((p, idx) => {
      const x = padding + (idx / Math.max(chartPoints.length - 1, 1)) * (width - padding * 2);
      const y = height - padding - ((p.rm - minRm) / rmDiff) * (height - padding * 2);
      const yVol = height - padding - ((p.volumen - minVol) / volDiff) * (height - padding * 2);

      points.push({
        x,
        yRm: y,
        yVol,
        fecha: p.fecha.split('-').reverse().join('/'),
        rm: p.rm,
        volumen: p.volumen,
        reps: p.reps,
        peso: p.peso
      });

      return `${x},${y}`;
    });

    const pointsVol = chartPoints.map((p, idx) => {
      const x = padding + (idx / Math.max(chartPoints.length - 1, 1)) * (width - padding * 2);
      const y = height - padding - ((p.volumen - minVol) / volDiff) * (height - padding * 2);
      return `${x},${y}`;
    });

    const pathRm = chartPoints.length > 1 ? `M ${pointsRm.join(' L ')}` : '';
    const pathVol = chartPoints.length > 1 ? `M ${pointsVol.join(' L ')}` : '';

    return { pathRm, pathVol, points, minRm, maxRm, minVol, maxVol };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartPoints]);

  const pdfReportSummary = useMemo(() => {
    if (!selectedAthleteForEvolution) return [];
    
    const start = new Date(pdfStartDate);
    const end = new Date(pdfEndDate);
    end.setHours(23, 59, 59, 999);

    const historyInPeriod = evolutionHistoryData.filter(d => {
      const dDate = new Date(d.fecha);
      return dDate >= start && dDate <= end;
    });

    const grouped: Record<string, any[]> = {};
    historyInPeriod.forEach(row => {
      if (!grouped[row.ejercicio]) {
        grouped[row.ejercicio] = [];
      }
      grouped[row.ejercicio].push(row);
    });

    const summaryList: any[] = [];
    Object.entries(grouped).forEach(([exName, list]) => {
      const first = list[0];
      const last = list[list.length - 1];
      
      const rmStart = first.rm || 0;
      const rmEnd = last.rm || 0;
      const rmDiff = rmEnd - rmStart;
      const rmPct = rmStart > 0 ? (rmDiff / rmStart) * 100 : 0;

      const volStart = first.volumen || 0;
      const volEnd = last.volumen || 0;
      const volDiff = volEnd - volStart;
      const volPct = volStart > 0 ? (volDiff / volStart) * 100 : 0;

      summaryList.push({
        ejercicio: exName,
        rmInicial: rmStart,
        rmFinal: rmEnd,
        rmDeltaPct: rmPct,
        volInicial: volStart,
        volFinal: volEnd,
        volDeltaPct: volPct,
        sesionesRegistradas: list.length
      });
    });

    return summaryList;
  }, [evolutionHistoryData, selectedAthleteForEvolution, pdfStartDate, pdfEndDate]);

  const handlePdfDateRangeChange = (val: '30' | '60' | '90' | 'custom') => {
    setPdfDateRange(val);
    if (val !== 'custom') {
      const days = parseInt(val, 10);
      const d = new Date();
      d.setDate(d.getDate() - days);
      setPdfStartDate(d.toISOString().split('T')[0]);
      setPdfEndDate(new Date().toISOString().split('T')[0]);
    }
  };

  const handlePrintPDFReport = async () => {
    if (!selectedAthleteForEvolution) return;

    const plan = trainerSubscription?.plan || 'free';
    if (plan === 'free') {
      showToast('⚠️ Generar Reportes PDF de Progreso es una funcionalidad Premium. Actualiza a un plan de pago para usarla.', 'info');
      return;
    }

    const reportEl = pdfReportRef.current;
    if (!reportEl) {
      showToast('Error interno: no se encontró el contenido del reporte.', 'error');
      return;
    }

    try {
      setIsGeneratingPdf(true);

      reportEl.style.position = 'absolute';
      reportEl.style.left = '0';
      reportEl.style.top = '0';
      reportEl.style.opacity = '1';
      reportEl.style.pointerEvents = 'auto';
      reportEl.style.zIndex = '-9999';

      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));

      // Carga diferida: jsPDF + html2canvas pesan ~580KB juntas y solo hacen
      // falta acá, cuando el usuario (con plan pago) realmente exporta un PDF.
      const [{ default: html2canvas }, { default: jsPDF }] = await Promise.all([
        import('html2canvas'),
        import('jspdf')
      ]);

      const canvas = await html2canvas(reportEl, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
      });

      reportEl.style.position = 'absolute';
      reportEl.style.left = '-9999px';
      reportEl.style.top = '0';
      reportEl.style.opacity = '0';
      reportEl.style.pointerEvents = 'none';
      reportEl.style.zIndex = '-1';

      const imgData = canvas.toDataURL('image/png');
      const pdf = new jsPDF('p', 'mm', 'a4');
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const margin = 10;
      const imgWidth = pageWidth - (margin * 2);
      const imgHeight = (canvas.height * imgWidth) / canvas.width;
      const pageContentHeight = pageHeight - (margin * 2);

      if (imgHeight <= pageContentHeight) {
        pdf.addImage(imgData, 'PNG', margin, margin, imgWidth, imgHeight);
      } else {
        const totalPages = Math.ceil(imgHeight / pageContentHeight);
        const scaleFactor = canvas.width / imgWidth;

        for (let page = 0; page < totalPages; page++) {
          if (page > 0) pdf.addPage();

          const sourceY = page * pageContentHeight * scaleFactor;
          const sourceH = Math.min(pageContentHeight * scaleFactor, canvas.height - sourceY);
          const destH = sourceH / scaleFactor;

          const sliceCanvas = document.createElement('canvas');
          sliceCanvas.width = canvas.width;
          sliceCanvas.height = sourceH;
          const sliceCtx = sliceCanvas.getContext('2d');
          if (sliceCtx) {
            sliceCtx.fillStyle = '#ffffff';
            sliceCtx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
            sliceCtx.drawImage(canvas, 0, sourceY, canvas.width, sourceH, 0, 0, canvas.width, sourceH);
          }

          const sliceData = sliceCanvas.toDataURL('image/png');
          pdf.addImage(sliceData, 'PNG', margin, margin, imgWidth, destH);
        }
      }

      const athleteName = selectedAthleteForEvolution.nombre?.replace(/\s+/g, '_') || 'Atleta';
      const dateStr = new Date().toISOString().split('T')[0];
      const fileName = `Reporte_${athleteName}_${dateStr}.pdf`;

      pdf.save(fileName);
      showToast(`✅ Reporte PDF descargado: ${fileName}`, 'success');
    } catch (err: any) {
      console.error('Error al generar PDF:', err);
      showToast('Error al generar el PDF: ' + (err.message || 'Intenta de nuevo'), 'error');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const dialogRef = useModalA11y<HTMLDivElement>({ isOpen: isOpen && !!selectedAthleteForEvolution, onClose });

  if (!isOpen || !selectedAthleteForEvolution) return null;

  return (
    <>
      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- backdrop de modal: cierra al hacer click afuera (conveniencia de mouse); el diálogo de abajo ya tiene cierre con Escape y foco atrapado vía useModalA11y */}
      <div className="modal-overlay modal-overlay-enter open" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 9999 }} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <div
          ref={dialogRef}
          className="modal-box modal-enter"
          style={{ maxWidth: '800px', width: '95%', maxHeight: '85vh', overflowY: 'auto', border: '1px solid var(--theme-border)', boxShadow: 'none' }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="evolution-modal-title"
          tabIndex={-1}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.06)', paddingBottom: '12px', marginBottom: '15px' }}>
            <h3 id="evolution-modal-title" style={{ margin: 0, fontFamily: "'Inter', sans-serif", color: 'var(--theme-primary)', fontSize: '1.05rem', letterSpacing: '0' }}>
              📈 EVOLUCIÓN Y REPORTES
            </h3>
            <button type="button" onClick={onClose} aria-label="Cerrar evolución" style={{ background: 'none', border: 'none', color: '#a4b0a8', fontSize: '20px', cursor: 'pointer' }}>&times;</button>
          </div>

          <div style={{ fontSize: '12px', color: '#a4b0a8', marginBottom: '15px' }}>
            Atleta: <span style={{ color: 'white', fontWeight: 700 }}>{selectedAthleteForEvolution.nombre}</span> | Objetivo: <span style={{ color: 'var(--theme-secondary)', fontWeight: 600 }}>{selectedAthleteForEvolution.objetivo || 'Sin objetivo'}</span>
          </div>

          {loadingEvolution ? (
            <div style={{ textAlign: 'center', padding: '40px', color: 'var(--theme-primary)', fontFamily: 'Inter, sans-serif', fontSize: '12px' }}>
              Cargando historial de progresión del atleta...
            </div>
          ) : evolutionHistoryData.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px', color: '#a4b0a8', fontSize: '12px', background: 'rgba(255,255,255,0.01)', border: '1px dashed rgba(255,255,255,0.1)', borderRadius: '10px' }}>
              {requestedExercise
                ? <>No hay registros de <strong>{requestedExercise}</strong> para este atleta.</>
                : 'El atleta aún no tiene sesiones registradas. Registra entrenamientos para ver las métricas de evolución.'}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: '20px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', background: 'rgba(255,255,255,0.01)', padding: '16px', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.04)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                    <label htmlFor="evolution-exercise" style={{ fontSize: '12px', fontWeight: 700, color: '#a4b0a8', fontFamily: "'Inter', sans-serif", letterSpacing: '0' }}>Auditar ejercicio</label>
                    <select
                      id="evolution-exercise"
                      value={selectedEvolutionExercise}
                      onChange={(e) => setSelectedEvolutionExercise(e.target.value)}
                      style={{ maxWidth: '100%', background: 'rgba(0,0,0,0.35)', border: '1px solid var(--theme-border)', borderRadius: '6px', color: 'white', padding: '6px 12px', fontSize: '12px' }}
                    >
                      {requestedExercise && !evolutionExercises.includes(requestedExercise) && (
                        <option value={requestedExercise}>{requestedExercise}</option>
                      )}
                      {evolutionExercises.map(exName => (
                        <option key={exName} value={exName}>🏋️ {exName}</option>
                      ))}
                    </select>
                  </div>

                  {chartPoints.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '30px', color: '#a4b0a8', fontSize: '12px' }}>
                      No hay registros para el ejercicio seleccionado.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      <div style={{ position: 'relative' }}>
                        <svg viewBox="0 0 520 200" style={{ width: '100%', height: 'auto', background: 'rgba(0,0,0,0.4)', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.05)', padding: '10px' }}>
                          <line x1="30" y1="20" x2="30" y2="170" stroke="rgba(255,255,255,0.15)" strokeWidth="1" />
                          <line x1="30" y1="170" x2="490" y2="170" stroke="rgba(255,255,255,0.15)" strokeWidth="1" />
                          <line x1="30" y1="57" x2="490" y2="57" stroke="rgba(255,255,255,0.03)" strokeWidth="1" strokeDasharray="3,3" />
                          <line x1="30" y1="95" x2="490" y2="95" stroke="rgba(255,255,255,0.03)" strokeWidth="1" strokeDasharray="3,3" />
                          <line x1="30" y1="132" x2="490" y2="132" stroke="rgba(255,255,255,0.03)" strokeWidth="1" strokeDasharray="3,3" />

                          {svgElements.pathRm && (
                            <path d={svgElements.pathRm} fill="none" stroke="#fbbf24" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ filter: 'drop-shadow(0 0 4px rgba(251, 191, 36, 0.4))' }} />
                          )}
                          {svgElements.pathVol && (
                            <path d={svgElements.pathVol} fill="none" stroke="#91b6a1" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="4,2" style={{ filter: 'drop-shadow(0 0 3px rgba(145, 182, 161, 0.3))' }} />
                          )}
                          {svgElements.points.map((pt, idx) => (
                            <g key={idx}>
                              <circle cx={pt.x} cy={pt.yRm} r="4" fill="#fbbf24" stroke="#090f1d" strokeWidth="1.5" />
                              <title>{`Fecha: ${pt.fecha}\n1RM: ${Math.round(pt.rm)} kg\nPeso: ${pt.peso} kg\nReps: ${pt.reps}`}</title>
                            </g>
                          ))}
                        </svg>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'center', gap: '20px', fontSize: '12px', fontFamily: "'Inter', sans-serif", color: '#a4b0a8' }}>
                        <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}><span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#fbbf24' }}></span> Fuerza (1RM)</span>
                        <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}><span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#91b6a1' }}></span> Volumen</span>
                      </div>
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', background: 'rgba(255,255,255,0.01)', padding: '16px', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.04)', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <span style={{ fontSize: '12px', fontWeight: 700, color: '#a4b0a8', fontFamily: "'Inter', sans-serif", letterSpacing: '0' }}>GENERADOR DE REPORTES PDF</span>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#a4b0a8', fontFamily: "'Inter', sans-serif", letterSpacing: '0', marginBottom: '4px' }}>RANGO DE FECHAS</label>
                      <select value={pdfDateRange} onChange={(e) => handlePdfDateRangeChange(e.target.value as any)} style={{ width: '100%', background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', color: 'white', padding: '8px 10px', fontSize: '12px', outline: 'none', marginBottom: '8px' }}>
                        <option value="30">📅 Últimos 30 días</option>
                        <option value="60">📅 Últimos 60 días</option>
                        <option value="90">📅 Últimos 90 días</option>
                        <option value="custom">⚙️ Rango personalizado</option>
                      </select>
                      {pdfDateRange === 'custom' && (
                        <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
                          <input type="date" value={pdfStartDate} onChange={(e) => setPdfStartDate(e.target.value)} style={{ flex: 1, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '6px', fontSize: '12px' }} />
                          <input type="date" value={pdfEndDate} onChange={(e) => setPdfEndDate(e.target.value)} style={{ flex: 1, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '6px', fontSize: '12px' }} />
                        </div>
                      )}
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#a4b0a8', fontFamily: "'Inter', sans-serif", letterSpacing: '0', marginBottom: '4px' }}>COMENTARIOS / FEEDBACK DEL COACH</label>
                      <textarea placeholder="Consejos de recuperación, fatiga percibida, qué mejorar el próximo mes..." value={pdfFeedbackText} onChange={(e) => setPdfFeedbackText(e.target.value)} rows={3} style={{ width: '100%', background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', color: 'white', padding: '10px', fontSize: '12px', resize: 'vertical' }} />
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '10px' }}>
                    {trainerSubscription?.plan === 'free' ? (
                      <div style={{ background: 'linear-gradient(135deg, rgba(239, 68, 68, 0.1), rgba(118, 152, 136, 0.05))', border: '1px solid rgba(239, 68, 68, 0.25)', borderRadius: '10px', padding: '10px 14px', fontSize: '12px', color: 'rgba(255,255,255,0.85)', lineHeight: '1.4' }}>
                        🔒 <strong>REPORTES DE PROGRESO PDF:</strong> Esta es una función exclusiva de los planes premium (Iniciación, Intermedio, Profesional). Permite generar reportes de progreso listos para imprimir con tu logotipo y eslogan.
                      </div>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#34d399', fontFamily: "'Inter', sans-serif" }}>
                        ⭐ Premium Activo ({trainerSubscription?.plan.toUpperCase()}) — Reportes ilimitados habilitados.
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={handlePrintPDFReport}
                      disabled={isGeneratingPdf}
                      style={{
                        width: '100%',
                        background: trainerSubscription?.plan === 'free' ? 'rgba(255,255,255,0.03)' : 'var(--theme-btn-gradient)',
                        border: trainerSubscription?.plan === 'free' ? '1px solid rgba(255,255,255,0.08)' : 'none',
                        color: trainerSubscription?.plan === 'free' ? '#a4b0a8' : 'white',
                        padding: '12px',
                        borderRadius: '8px',
                        fontSize: '12px',
                        fontFamily: "'Inter', sans-serif",
                        fontWeight: 700,
                        cursor: 'pointer',
                        boxShadow: trainerSubscription?.plan === 'free' ? 'none' : '0 0 15px var(--theme-btn-glow)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px'
                      }}
                    >
                      {isGeneratingPdf ? '⏳ Generando PDF...' : trainerSubscription?.plan === 'free' ? '🔒 Descargar Reporte PDF' : '📄 Descargar Reporte PDF'}
                    </button>
                  </div>
                </div>
              </div>

              {evolutionSessions.some(s => s.express_mode) && (
                <div style={{
                  background: 'rgba(234, 179, 8, 0.04)',
                  border: '1px solid rgba(234, 179, 8, 0.2)',
                  borderRadius: '12px',
                  padding: '16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                    <span style={{ fontSize: '12px', fontWeight: 700, color: '#eab308', fontFamily: "'Inter', sans-serif", letterSpacing: '0', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      ⚡ AUDITORÍA DE SÚPER SERIES (ADAPTACIONES EN VIVO)
                    </span>
                    <span style={{ fontSize: '12px', color: '#a4b0a8' }}>
                      El atleta adaptó ejercicios en súper series / circuitos
                    </span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {evolutionSessions.filter(s => s.express_mode).map((sesion: any) => (
                      <div
                        key={sesion.id}
                        style={{
                          background: 'rgba(0,0,0,0.3)',
                          border: '1px solid rgba(255,255,255,0.06)',
                          borderRadius: '8px',
                          padding: '10px 12px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '6px'
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: '12px', fontWeight: 600, color: 'white' }}>
                            📅 {sesion.fecha ? sesion.fecha.split('-').reverse().join('/') : '-'}
                          </span>
                          <span style={{
                            background: 'rgba(234, 179, 8, 0.2)',
                            color: '#eab308',
                            borderRadius: '4px',
                            padding: '1px 6px',
                            fontSize: '12px',
                            fontWeight: 700,
                            fontFamily: "'Inter', sans-serif"
                          }}>
                            SÚPER SERIE
                          </span>
                        </div>
                        {Array.isArray(sesion.express_blocks) && sesion.express_blocks.length > 0 ? (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                            {sesion.express_blocks.map((block: any, bIdx: number) => (
                              <span
                                key={block.block_id || bIdx}
                                style={{
                                  background: 'rgba(255,255,255,0.03)',
                                  border: '1px solid rgba(234, 179, 8, 0.2)',
                                  borderRadius: '4px',
                                  padding: '3px 6px',
                                  fontSize: '12px',
                                  color: 'rgba(255,255,255,0.85)'
                                }}
                              >
                                <strong style={{ color: '#eab308' }}>Bloque {String.fromCharCode(65 + bIdx)}:</strong>{' '}
                                {Array.isArray(block.exercise_names) ? block.exercise_names.join(' + ') : 'Ejercicios agrupados'}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span style={{ fontSize: '12px', color: '#a4b0a8', fontStyle: 'italic' }}>
                            Sin detalle de bloques registrado.
                          </span>
                        )}
                        {sesion.notas_generales && (
                          <span style={{ fontSize: '12px', fontStyle: 'italic', color: '#a4b0a8' }}>
                            "{sesion.notas_generales}"
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div
        id="evolutionlab-pdf-report"
        ref={pdfReportRef}
        style={{
          position: 'absolute',
          left: '-9999px',
          top: '0',
          width: '794px',
          opacity: 0,
          pointerEvents: 'none',
          zIndex: -1,
          background: '#ffffff',
          color: '#000000',
          padding: '30px',
          fontFamily: "'Inter', 'Segoe UI', Arial, sans-serif",
          fontSize: '12px',
          lineHeight: '1.5',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #ff6b00', paddingBottom: '15px', marginBottom: '20px' }}>
          <div>
            {profile?.logo_url ? (
              <img src={profile.logo_url} alt="Logo" style={{ maxHeight: '60px', maxWidth: '150px', objectFit: 'contain' }} />
            ) : (
              <h2 style={{ margin: 0, color: '#ff6b00', fontFamily: "'Inter', sans-serif", fontSize: '20px' }}>
                {profile?.marca?.nombre_display || 'EVOLUTION LAB'}
              </h2>
            )}
            {profile?.marca?.eslogan && (
              <p style={{ margin: '4px 0 0 0', fontSize: '12px', fontStyle: 'italic', color: '#666' }}>{profile.marca.eslogan}</p>
            )}
          </div>
          <div style={{ textAlign: 'right' }}>
            <h1 style={{ margin: 0, fontSize: '16px', fontFamily: "'Inter', sans-serif" }}>REPORTE DE EVOLUCIÓN MENSUAL</h1>
            <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: '#555' }}>
              Periodo: {new Date(pdfStartDate).toLocaleDateString()} al {new Date(pdfEndDate).toLocaleDateString()}
            </p>
          </div>
        </div>

        <div style={{ background: '#edf2ee', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '12px 15px', marginBottom: '20px', display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#333' }}>
          <div>
            <p style={{ margin: '0 0 4px 0' }}><strong>Atleta:</strong> {selectedAthleteForEvolution.nombre}</p>
            <p style={{ margin: 0 }}><strong>Email:</strong> {selectedAthleteForEvolution.email}</p>
          </div>
          <div style={{ textAlign: 'right' }}>
            <p style={{ margin: '0 0 4px 0' }}><strong>Objetivo:</strong> {selectedAthleteForEvolution.objetivo || 'Hipertrofia / Fuerza'}</p>
            <p style={{ margin: 0 }}><strong>Coach:</strong> {profile?.nombre}</p>
          </div>
        </div>

        <h3 style={{ fontFamily: "'Inter', sans-serif", borderBottom: '1px solid #ddd', paddingBottom: '4px', fontSize: '12px', color: '#1a1a1a', marginTop: '20px', textTransform: 'none', letterSpacing: '0' }}>
          📊 ANÁLISIS DE SOBRECARGA PROGRESIVA
        </h3>
        
        {pdfReportSummary.length === 0 ? (
          <p style={{ fontSize: '12px', fontStyle: 'italic', color: '#666', padding: '15px 0' }}>No hay registros de ejercicios completados en este periodo.</p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', marginTop: '10px', textAlign: 'left' }}>
            <thead>
              <tr style={{ background: '#f1f5f9', borderBottom: '2px solid #cbd5e1', color: '#334155' }}>
                <th style={{ padding: '8px 10px' }}>Ejercicio</th>
                <th style={{ padding: '8px 10px', textAlign: 'center' }}>Sesiones</th>
                <th style={{ padding: '8px 10px', textAlign: 'right' }}>1RM Inicial</th>
                <th style={{ padding: '8px 10px', textAlign: 'right' }}>1RM Final</th>
                <th style={{ padding: '8px 10px', textAlign: 'right' }}>Progreso 1RM</th>
                <th style={{ padding: '8px 10px', textAlign: 'right' }}>Vol. Inicial</th>
                <th style={{ padding: '8px 10px', textAlign: 'right' }}>Vol. Final</th>
                <th style={{ padding: '8px 10px', textAlign: 'right' }}>Progreso Vol.</th>
              </tr>
            </thead>
            <tbody>
              {pdfReportSummary.map((item, idx) => (
                <tr key={idx} style={{ borderBottom: '1px solid #e2e8f0', color: '#1a211e' }}>
                  <td style={{ padding: '8px 10px', fontWeight: 'bold' }}>{item.ejercicio}</td>
                  <td style={{ padding: '8px 10px', textAlign: 'center' }}>{item.sesionesRegistradas}</td>
                  <td style={{ padding: '8px 10px', textAlign: 'right' }}>{Math.round(item.rmInicial)} kg</td>
                  <td style={{ padding: '8px 10px', textAlign: 'right' }}>{Math.round(item.rmFinal)} kg</td>
                  <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 'bold', color: item.rmDeltaPct >= 0 ? '#15803d' : '#b91c1c' }}>
                    {item.rmDeltaPct >= 0 ? '+' : ''}{item.rmDeltaPct.toFixed(1)}%
                  </td>
                  <td style={{ padding: '8px 10px', textAlign: 'right' }}>{Math.round(item.volInicial).toLocaleString()} kg</td>
                  <td style={{ padding: '8px 10px', textAlign: 'right' }}>{Math.round(item.volFinal).toLocaleString()} kg</td>
                  <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 'bold', color: item.volDeltaPct >= 0 ? '#15803d' : '#b91c1c' }}>
                    {item.volDeltaPct >= 0 ? '+' : ''}{item.volDeltaPct.toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {pdfFeedbackText.trim() && (
          <div style={{ marginTop: '25px' }}>
            <h3 style={{ fontFamily: "'Inter', sans-serif", borderBottom: '1px solid #ddd', paddingBottom: '4px', fontSize: '12px', color: '#1a1a1a', textTransform: 'none', letterSpacing: '0' }}>
              📝 CONSEJOS Y FEEDBACK DEL COACH
            </h3>
            <div style={{ padding: '12px 16px', background: '#edf2ee', borderLeft: '3px solid #ff6b00', fontSize: '12px', color: '#334155', fontStyle: 'italic', whiteSpace: 'pre-line', lineHeight: '1.5', marginTop: '8px' }}>
              "{pdfFeedbackText}"
            </div>
          </div>
        )}

        <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '12px', marginTop: '30px', display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#64748b' }}>
          <span>Generado automáticamente por Evolution Lab</span>
          <span>© {new Date().getFullYear()} {profile?.marca?.nombre_display || profile?.nombre}</span>
        </div>
      </div>
    </>
  );
};

export default EvolutionModal;
