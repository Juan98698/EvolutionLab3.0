import React, { useState, useEffect } from 'react';
import { supabase } from '../../../lib/supabaseClient';
import { Profile, ValoracionAntropometrica } from '../../../types/database.types';
import { ANTHROPOMETRY_METHOD_LABELS, getSomatotypeDiagnostic, isRecordedMeasurement, processFullAnthropometry } from '../../../lib/anthropometryEngine';
import SomatochartCanvas from '../../anthropometry/SomatochartCanvas';
import FourMassesPieChart from '../../anthropometry/FourMassesPieChart';
import AnthropometryReportPDF from '../../anthropometry/AnthropometryReportPDF';
import { useModalA11y } from '../../../hooks/useModalA11y';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';

interface AnthropometryModalProps {
  isOpen: boolean;
  onClose: () => void;
  atleta: Profile;
  trainerProfile: Profile | null;
  showToast: (msg: string, type: 'success' | 'error' | 'info') => void;
  onOpenNutritionPlan?: (atleta: Profile, valuation: ValoracionAntropometrica) => void;
}

function recordedMeasurements(values: Record<string, number | ''>): Record<string, number> {
  return Object.fromEntries(Object.entries(values).filter((entry): entry is [string, number] => isRecordedMeasurement(entry[1])));
}

export const AnthropometryModal: React.FC<AnthropometryModalProps> = ({
  isOpen,
  onClose,
  atleta,
  trainerProfile,
  showToast,
  onOpenNutritionPlan,
}) => {
  const [activeTab, setActiveTab] = useState<'medidas' | 'macros' | 'resultados'>('medidas');
  const [metodo, setMetodo] = useState<ValoracionAntropometrica['metodo']>('Yuhasz');
  const [saving, setSaving] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [latestValuation, setLatestValuation] = useState<ValoracionAntropometrica | null>(null);

  // Handlers para permitir borrar inputs completamente sin que quede un '0' colgado
  const handleNumInput = (val: string, setter: (n: any) => void) => {
    if (val === '' || val === '-') {
      setter('');
    } else {
      const parsed = Number(val);
      setter(isNaN(parsed) ? '' : parsed);
    }
  };

  const handleNestedNumInput = (
    field: string,
    val: string,
    stateObj: Record<string, any>,
    setter: (newObj: any) => void
  ) => {
    if (val === '' || val === '-') {
      setter({ ...stateObj, [field]: '' });
    } else {
      const parsed = Number(val);
      setter({ ...stateObj, [field]: isNaN(parsed) ? '' : parsed });
    }
  };

  // Datos básicos
  const [peso, setPeso] = useState<number | ''>('');
  const [estatura, setEstatura] = useState<number | ''>('');
  const [estaturaSentado, setEstaturaSentado] = useState<number | ''>('');
  const [edad, setEdad] = useState<number | ''>('');
  const [genero, setGenero] = useState<'masculino' | 'femenino'>(atleta?.sexo || 'masculino');
  const getAjusteDefault = (obj: string): number => {
    if (!obj) return 0;
    if (obj.includes('Agresiva')) return -20;
    if (obj.includes('Pérdida')) return -15;
    if (obj.includes('Hipertrofia')) return 15;
    if (obj.includes('Ganancia')) return 10;
    if (obj.includes('Recomposición') || obj.includes('Recomposicion')) return 0;
    return 0;
  };

  const [objetivo, setObjetivo] = useState<string>(atleta?.objetivo || 'Recomposición Corporal');
  const [frecuenciaEntreno, setFrecuenciaEntreno] = useState<string>('3-4');

  const handleObjetivoChange = (newObj: string) => {
    setObjetivo(newObj);
    setAjusteCaloricoPct(getAjusteDefault(newObj));
  };

  // Pliegues (mm)
  const [pliegues, setPliegues] = useState<Record<string, number | ''>>({});

  // Perímetros (cm)
  const [perimetros, setPerimetros] = useState<Record<string, number | ''>>({});

  // Diámetros (cm)
  const [diametros, setDiametros] = useState<Record<string, number | ''>>({});

  // Balance y Macros
  const [ajusteCaloricoPct, setAjusteCaloricoPct] = useState<number | ''>(() => getAjusteDefault(atleta?.objetivo || 'Recomposición Corporal'));
  const [gProteinaKg, setGProteinaKg] = useState<number | ''>(2.0);
  const [gGrasaKg, setGGrasaKg] = useState<number | ''>(1.0);

  useEffect(() => {
    if (!isOpen || !atleta.id) return;
    let current = true;
    const loadLatestValuation = async () => {
      try {
        const { data, error } = await supabase.from('valoraciones_antropometricas')
          .select('*')
          .eq('cliente_id', atleta.id)
          .order('fecha', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (current && !error) setLatestValuation(data);
      } catch (err) {
        console.error('Error al cargar última valoración:', err);
      }
    };

    void loadLatestValuation();
    return () => { current = false; };
  }, [isOpen, atleta.id]);

  const loadPreviousMeasurements = (previous: ValoracionAntropometrica) => {
    setPeso(previous.peso || '');
    setEstatura(previous.estatura || '');
    setEstaturaSentado(previous.estatura_sentado || '');
    setEdad(previous.edad || '');
    if (previous.genero) setGenero(previous.genero);
    setMetodo(previous.metodo);
    if (previous.objetivo) setObjetivo(previous.objetivo);
    if (previous.frecuencia_entreno) setFrecuenciaEntreno(previous.frecuencia_entreno);
    setPliegues(recordedMeasurements({ ...previous.pliegues }));
    setPerimetros(recordedMeasurements({ ...previous.perimetros }));
    const { anteroposterior: _legacyWrist, ...measuredDiameters } = previous.diametros ?? {};
    setDiametros(recordedMeasurements(measuredDiameters));
    setAjusteCaloricoPct(previous.ajuste_calorico_pct ?? getAjusteDefault(previous.objetivo || objetivo));
    if (previous.macros?.proteina?.gPerKg) setGProteinaKg(previous.macros.proteina.gPerKg);
    if (previous.macros?.grasa?.gPerKg) setGGrasaKg(previous.macros.grasa.gPerKg);
  };

  const dialogRef = useModalA11y<HTMLDivElement>({
    isOpen,
    onClose,
  });

  if (!isOpen) return null;

  const cleanPerimetros = recordedMeasurements(perimetros);
  if (metodo !== 'ISAK') delete cleanPerimetros.cefalico;

  // Cálculo en tiempo real de la valoración completa
  const computed = isRecordedMeasurement(peso) && isRecordedMeasurement(estatura) && isRecordedMeasurement(edad) && Number.isInteger(edad)
    ? processFullAnthropometry({
      cliente_id: atleta.id,
      entrenador_id: trainerProfile?.id,
      fecha: new Date().toISOString().split('T')[0],
      edad,
      peso,
      estatura,
      estatura_sentado: metodo === 'ISAK' && isRecordedMeasurement(estaturaSentado) ? estaturaSentado : undefined,
      metodo,
      objetivo,
      frecuencia_entreno: frecuenciaEntreno,
      pliegues: recordedMeasurements(pliegues),
      perimetros: cleanPerimetros,
      diametros: recordedMeasurements(diametros),
      ajuste_calorico_pct: ajusteCaloricoPct === '' ? 0 : Number(ajusteCaloricoPct),
      g_proteina_kg: Number(gProteinaKg) || 0,
      g_grasa_kg: Number(gGrasaKg) || 0,
      genero,
    }) : null;

  // Guardar en Supabase
  const handleSave = async () => {
    if (!computed) return;
    setSaving(true);
    try {
      // Garantizar que entrenador_id esté poblado si trainerProfile.id venía nulo
      const { data: authData } = await supabase.auth.getUser();
      const currentTrainerId = trainerProfile?.id || authData.user?.id || null;

      // Extraer campos calculados dinámicamente que no corresponden a columnas de la base de datos
      const { agua_recomendada_l: _agua_recomendada_l, ...dbPayload } = computed;
      if (!dbPayload.entrenador_id && currentTrainerId) {
        dbPayload.entrenador_id = currentTrainerId;
      }

      // Eliminar claves con valores undefined para evitar payload corrupto en Supabase
      const cleanDbPayload = Object.fromEntries(
        Object.entries(dbPayload).filter(([_, v]) => v !== undefined)
      );

      const { error } = await supabase.from('valoraciones_antropometricas').insert([cleanDbPayload]);
      if (error) throw error;

      // Persistir el sexo y objetivo del atleta en su perfil para sincronización global
      if (atleta?.id) {
        await supabase
          .from('profiles')
          .update({
            sexo: genero,
            objetivo: objetivo,
          })
          .eq('id', atleta.id);
      }

      showToast('🎉 ¡Valoración antropométrica guardada exitosamente!', 'success');
      // Mantenemos el modal abierto sin ejecutar onClose()
    } catch (err: any) {
      showToast('Error al guardar valoración: ' + (err.message || err), 'error');
    } finally {
      setSaving(false);
    }
  };

  // Generar y Descargar PDF Nativo de 3 páginas en 1 clic
  const handleDownloadPDF = async () => {
    if (!computed) return;
    setDownloadingPdf(true);
    try {
      const page1Element = document.getElementById('anthropometry-pdf-page-1');
      const page2Element = document.getElementById('anthropometry-pdf-page-2');
      const page3Element = document.getElementById('anthropometry-pdf-page-3');

      if (!page1Element || !page2Element || !page3Element) {
        throw new Error('No se encontraron las páginas del informe PDF.');
      }

      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = pdf.internal.pageSize.getHeight();

      for (const [index, pdfPage] of [page1Element, page2Element, page3Element].entries()) {
        if (index > 0) pdf.addPage();
        const canvas = await html2canvas(pdfPage, { scale: 2, useCORS: true });
        const scale = Math.min(pdfWidth / canvas.width, pdfHeight / canvas.height);
        const fittedWidth = canvas.width * scale;
        const fittedHeight = canvas.height * scale;
        pdf.addImage(canvas.toDataURL('image/png'), 'PNG', (pdfWidth - fittedWidth) / 2, 0, fittedWidth, fittedHeight, undefined, 'FAST');
      }

      pdf.save(`Valoracion_${atleta.nombre.replace(/\s+/g, '_')}_${computed.fecha}.pdf`);

      showToast('📄 PDF de 3 páginas descargado correctamente con tu Marca Blanca', 'success');
    } catch (err: any) {
      showToast('Error al generar PDF: ' + (err.message || err), 'error');
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <div className="modal-overlay modal-overlay-enter open" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 99999 }}>
      <div
        ref={dialogRef}
        className="modal-box modal-enter"
        style={{ maxWidth: '850px', width: '95%', maxHeight: '90vh', overflowY: 'auto', border: '1px solid var(--theme-border)', boxShadow: 'none', background: '#121716' }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="anthropometry-title"
        tabIndex={-1}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '14px', marginBottom: '16px' }}>
          <div>
            <h3 id="anthropometry-title" style={{ margin: 0, fontFamily: "'Inter', sans-serif", color: 'var(--theme-primary)', fontSize: '1.1rem', letterSpacing: '0' }}>
              📐 VALORACIÓN ANTROPOMÉTRICA & MACROS
            </h3>
            <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#a4b0a8' }}>
              Atleta: <strong style={{ color: 'white' }}>{atleta.nombre}</strong> ({atleta.email})
            </p>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#a4b0a8', fontSize: '24px', cursor: 'pointer' }}>&times;</button>
        </div>

        {/* Desplegable de Método Antropométrico */}
        <div style={{ marginBottom: '16px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '10px', padding: '12px' }}>
          <label htmlFor="anthropometry-method" style={{ display: 'block', fontSize: '12px', fontWeight: 800, fontFamily: 'Inter, sans-serif', color: '#91b6a1', marginBottom: '6px' }}>
            SELECCIONA EL MÉTODO DE EVALUACIÓN:
          </label>
          <select
            id="anthropometry-method"
            value={metodo}
            onChange={(e) => setMetodo(e.target.value as ValoracionAntropometrica['metodo'])}
            style={{ width: '100%', background: 'rgba(0,0,0,0.5)', border: '1px solid rgba(145, 182, 161,0.3)', borderRadius: '8px', color: 'white', padding: '10px', fontSize: '13px', fontFamily: 'Inter, sans-serif' }}
          >
            {Object.entries(ANTHROPOMETRY_METHOD_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </div>

        {/* Navegación por pestañas */}
        <div style={{ display: 'flex', gap: '8px', marginBottom: '20px', borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '8px' }}>
          <button
            onClick={() => setActiveTab('medidas')}
            style={{ padding: '8px 16px', borderRadius: '8px', border: 'none', background: activeTab === 'medidas' ? 'var(--theme-primary)' : 'transparent', color: activeTab === 'medidas' ? '#000' : '#fff', fontWeight: 800, fontFamily: 'Inter, sans-serif', fontSize: '12px', cursor: 'pointer' }}
          >
            1. MEDIDAS Y PLIEGUES
          </button>
          <button
            onClick={() => setActiveTab('macros')}
            style={{ padding: '8px 16px', borderRadius: '8px', border: 'none', background: activeTab === 'macros' ? 'var(--theme-primary)' : 'transparent', color: activeTab === 'macros' ? '#000' : '#fff', fontWeight: 800, fontFamily: 'Inter, sans-serif', fontSize: '12px', cursor: 'pointer' }}
          >
            2. BALANCE Y MACROS
          </button>
          <button
            onClick={() => setActiveTab('resultados')}
            style={{ padding: '8px 16px', borderRadius: '8px', border: 'none', background: activeTab === 'resultados' ? 'var(--theme-primary)' : 'transparent', color: activeTab === 'resultados' ? '#000' : '#fff', fontWeight: 800, fontFamily: 'Inter, sans-serif', fontSize: '12px', cursor: 'pointer' }}
          >
            3. RESULTADOS & SOMATOCARTA
          </button>
        </div>

        {/* PESTAÑA 1: MEDIDAS Y PLIEGUES */}
        {activeTab === 'medidas' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {latestValuation?.cliente_id === atleta.id && (
              <button type="button" className="btn btn-ghost" onClick={() => loadPreviousMeasurements(latestValuation)}>
                Cargar última valoración ({latestValuation.fecha})
              </button>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '12px' }}>
              <div>
                <label htmlFor="anthropometry-peso" style={{ fontSize: '12px', color: '#a4b0a8', display: 'block', marginBottom: '4px' }}>PESO (KG)</label>
                <input id="anthropometry-peso" type="number" value={peso} onChange={(e) => handleNumInput(e.target.value, setPeso)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '8px', boxSizing: 'border-box' }} />
              </div>
              <div>
                <label htmlFor="anthropometry-estatura" style={{ fontSize: '12px', color: '#a4b0a8', display: 'block', marginBottom: '4px' }}>ESTATURA (CM)</label>
                <input id="anthropometry-estatura" type="number" value={estatura} onChange={(e) => handleNumInput(e.target.value, setEstatura)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '8px', boxSizing: 'border-box' }} />
              </div>
              <div>
                <label htmlFor="anthropometry-edad" style={{ fontSize: '12px', color: '#a4b0a8', display: 'block', marginBottom: '4px' }}>EDAD</label>
                <input id="anthropometry-edad" type="number" value={edad} onChange={(e) => handleNumInput(e.target.value, setEdad)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '8px', boxSizing: 'border-box' }} />
              </div>
              <div>
                <label style={{ fontSize: '12px', color: '#a4b0a8', display: 'block', marginBottom: '4px' }}>SEXO / GÉNERO</label>
                <select value={genero} onChange={(e) => setGenero(e.target.value as any)} style={{ width: '100%', background: 'rgba(0,0,0,0.5)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '8px', boxSizing: 'border-box' }}>
                  <option value="masculino">👨 Masculino</option>
                  <option value="femenino">👩 Femenino</option>
                </select>
              </div>
              <div>
                <label style={{ fontSize: '12px', color: '#a4b0a8', display: 'block', marginBottom: '4px' }}>FRECUENCIA DE ENTRENO</label>
                <select value={frecuenciaEntreno} onChange={(e) => setFrecuenciaEntreno(e.target.value)} style={{ width: '100%', background: 'rgba(0,0,0,0.5)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '8px', boxSizing: 'border-box' }}>
                  <option value="1-2">1-2 días/sem (Baja x1.20)</option>
                  <option value="3-4">3-4 días/sem (Moderada x1.45)</option>
                  <option value="5-6">5-6 días/sem (Alta x1.65)</option>
                  <option value="diario">Diario / Atleta (Muy Alta x1.80)</option>
                </select>
              </div>
              <div>
                <label style={{ fontSize: '12px', color: '#a4b0a8', display: 'block', marginBottom: '4px' }}>OBJETIVO DEL ATLETA</label>
                <select value={objetivo} onChange={(e) => handleObjetivoChange(e.target.value)} style={{ width: '100%', background: 'rgba(0,0,0,0.5)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '8px', boxSizing: 'border-box' }}>
                  <option value="Recomposición Corporal">Recomposición Corporal (0%)</option>
                  <option value="Pérdida de Grasa (Déficit)">Pérdida de Grasa (-15%)</option>
                  <option value="Pérdida de Grasa Agresiva">Pérdida de Grasa Agresiva (-20%)</option>
                  <option value="Ganancia Muscular (Superávit)">Ganancia Muscular (+10%)</option>
                  <option value="Hipertrofia Avanzada">Hipertrofia Avanzada (+15%)</option>
                </select>
              </div>
              {metodo === 'ISAK' && (
                <div>
                  <label htmlFor="anthropometry-estaturaSentado" style={{ fontSize: '12px', color: '#a4b0a8', display: 'block', marginBottom: '4px' }}>ESTATURA SENTADO (CM)</label>
                  <input id="anthropometry-estaturaSentado" type="number" value={estaturaSentado} onChange={(e) => handleNumInput(e.target.value, setEstaturaSentado)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '8px', boxSizing: 'border-box' }} />
                </div>
              )}
            </div>

            {/* Pliegues Cutáneos */}
            <div>
              <h4 style={{ fontSize: '12px', fontFamily: 'Inter, sans-serif', color: '#91b6a1', margin: '12px 0 8px' }}>PLIEGUES CUTÁNEOS (MM)</h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '10px' }}>
                <div>
                  <label htmlFor="anthropometry-pliegues-triceps" style={{ fontSize: '12px', color: '#a4b0a8' }}>Tríceps</label>
                  <input id="anthropometry-pliegues-triceps" type="number" value={pliegues.triceps ?? ''} onChange={(e) => handleNestedNumInput('triceps', e.target.value, pliegues, setPliegues)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '6px' }} />
                </div>
                <div>
                  <label htmlFor="anthropometry-pliegues-subescapular" style={{ fontSize: '12px', color: '#a4b0a8' }}>Subescapular</label>
                  <input id="anthropometry-pliegues-subescapular" type="number" value={pliegues.subescapular ?? ''} onChange={(e) => handleNestedNumInput('subescapular', e.target.value, pliegues, setPliegues)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '6px' }} />
                </div>
                <div>
                  <label htmlFor="anthropometry-pliegues-suprailiaco" style={{ fontSize: '12px', color: '#a4b0a8' }}>Suprailíaco</label>
                  <input id="anthropometry-pliegues-suprailiaco" type="number" value={pliegues.suprailiaco ?? ''} onChange={(e) => handleNestedNumInput('suprailiaco', e.target.value, pliegues, setPliegues)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '6px' }} />
                </div>
                <div>
                  <label htmlFor="anthropometry-pliegues-abdominal" style={{ fontSize: '12px', color: '#a4b0a8' }}>Abdominal</label>
                  <input id="anthropometry-pliegues-abdominal" type="number" value={pliegues.abdominal ?? ''} onChange={(e) => handleNestedNumInput('abdominal', e.target.value, pliegues, setPliegues)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '6px' }} />
                </div>
                <div>
                  <label htmlFor="anthropometry-pliegues-muslo" style={{ fontSize: '12px', color: '#a4b0a8' }}>Muslo</label>
                  <input id="anthropometry-pliegues-muslo" type="number" value={pliegues.muslo ?? ''} onChange={(e) => handleNestedNumInput('muslo', e.target.value, pliegues, setPliegues)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '6px' }} />
                </div>
                <div>
                  <label htmlFor="anthropometry-pliegues-pantorrilla" style={{ fontSize: '12px', color: '#a4b0a8' }}>Pantorrilla</label>
                  <input id="anthropometry-pliegues-pantorrilla" type="number" value={pliegues.pantorrilla ?? ''} onChange={(e) => handleNestedNumInput('pantorrilla', e.target.value, pliegues, setPliegues)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '6px' }} />
                </div>
                {metodo === 'ISAK' && (
                  <>
                    <div>
                      <label htmlFor="anthropometry-pliegues-antebrazo" style={{ fontSize: '12px', color: '#a4b0a8' }}>Antebrazo</label>
                      <input id="anthropometry-pliegues-antebrazo" type="number" value={pliegues.antebrazo ?? ''} onChange={(e) => handleNestedNumInput('antebrazo', e.target.value, pliegues, setPliegues)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '6px' }} />
                    </div>
                    <div>
                      <label htmlFor="anthropometry-pliegues-supraespinal" style={{ fontSize: '12px', color: '#a4b0a8' }}>Supraespinal</label>
                      <input id="anthropometry-pliegues-supraespinal" type="number" value={pliegues.supraespinal ?? ''} onChange={(e) => handleNestedNumInput('supraespinal', e.target.value, pliegues, setPliegues)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '6px' }} />
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Perímetros Corporales */}
            <div>
              <h4 style={{ fontSize: '12px', fontFamily: 'Inter, sans-serif', color: '#91b6a1', margin: '12px 0 8px' }}>PERÍMETROS CORPORALES (CM)</h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '10px' }}>
                <div>
                  <label htmlFor="anthropometry-perimetros-brazo" style={{ fontSize: '12px', color: '#a4b0a8' }}>Brazo</label>
                  <input id="anthropometry-perimetros-brazo" type="number" value={perimetros.brazo ?? ''} onChange={(e) => handleNestedNumInput('brazo', e.target.value, perimetros, setPerimetros)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '6px' }} />
                </div>
                <div>
                  <label htmlFor="anthropometry-perimetros-brazo_contraido" style={{ fontSize: '12px', color: '#a4b0a8' }}>Brazo Contraído</label>
                  <input id="anthropometry-perimetros-brazo_contraido" type="number" value={perimetros.brazo_contraido ?? ''} onChange={(e) => handleNestedNumInput('brazo_contraido', e.target.value, perimetros, setPerimetros)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '6px' }} />
                </div>
                <div>
                  <label htmlFor="anthropometry-perimetros-torax" style={{ fontSize: '12px', color: '#a4b0a8' }}>Tórax</label>
                  <input id="anthropometry-perimetros-torax" type="number" value={perimetros.torax ?? ''} onChange={(e) => handleNestedNumInput('torax', e.target.value, perimetros, setPerimetros)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '6px' }} />
                </div>
                <div>
                  <label htmlFor="anthropometry-perimetros-cintura" style={{ fontSize: '12px', color: '#a4b0a8' }}>Cintura</label>
                  <input id="anthropometry-perimetros-cintura" type="number" value={perimetros.cintura ?? ''} onChange={(e) => handleNestedNumInput('cintura', e.target.value, perimetros, setPerimetros)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '6px' }} />
                </div>
                <div>
                  <label htmlFor="anthropometry-perimetros-cadera" style={{ fontSize: '12px', color: '#a4b0a8' }}>Cadera</label>
                  <input id="anthropometry-perimetros-cadera" type="number" value={perimetros.cadera ?? ''} onChange={(e) => handleNestedNumInput('cadera', e.target.value, perimetros, setPerimetros)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '6px' }} />
                </div>
                <div>
                  <label htmlFor="anthropometry-perimetros-muslo" style={{ fontSize: '12px', color: '#a4b0a8' }}>Muslo</label>
                  <input id="anthropometry-perimetros-muslo" type="number" value={perimetros.muslo ?? ''} onChange={(e) => handleNestedNumInput('muslo', e.target.value, perimetros, setPerimetros)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '6px' }} />
                </div>
                <div>
                  <label htmlFor="anthropometry-perimetros-pantorrilla" style={{ fontSize: '12px', color: '#a4b0a8' }}>Pantorrilla</label>
                  <input id="anthropometry-perimetros-pantorrilla" type="number" value={perimetros.pantorrilla ?? ''} onChange={(e) => handleNestedNumInput('pantorrilla', e.target.value, perimetros, setPerimetros)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '6px' }} />
                </div>
                {metodo === 'ISAK' && (
                  <div>
                    <label htmlFor="anthropometry-perimetros-cefalico" style={{ fontSize: '12px', color: '#a4b0a8' }}>Perímetro Cefálico</label>
                    <input id="anthropometry-perimetros-cefalico" type="number" value={perimetros.cefalico ?? ''} onChange={(e) => handleNestedNumInput('cefalico', e.target.value, perimetros, setPerimetros)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '6px' }} />
                  </div>
                )}
              </div>
            </div>

            {/* Diámetros Óseos */}
            <div>
              <h4 style={{ fontSize: '12px', fontFamily: 'Inter, sans-serif', color: '#91b6a1', margin: '12px 0 8px' }}>DIÁMETROS ÓSEOS (CM)</h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '10px' }}>
                <div>
                  <label htmlFor="anthropometry-diametros-codo" style={{ fontSize: '12px', color: '#a4b0a8' }}>Codo</label>
                  <input id="anthropometry-diametros-codo" type="number" step="0.1" value={diametros.codo ?? ''} onChange={(e) => handleNestedNumInput('codo', e.target.value, diametros, setDiametros)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '6px' }} />
                </div>
                <div>
                  <label htmlFor="anthropometry-diametros-rodilla" style={{ fontSize: '12px', color: '#a4b0a8' }}>Rodilla (diámetro bicondíleo del fémur)</label>
                  <input id="anthropometry-diametros-rodilla" type="number" step="0.1" value={diametros.rodilla ?? ''} onChange={(e) => handleNestedNumInput('rodilla', e.target.value, diametros, setDiametros)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '6px' }} />
                </div>
                <div>
                  <label htmlFor="anthropometry-diametros-muneca_biestiloidea" style={{ fontSize: '12px', color: '#a4b0a8' }}>Muñeca (diámetro biestiloideo)</label>
                  <input id="anthropometry-diametros-muneca_biestiloidea" type="number" step="0.1" value={diametros.muneca_biestiloidea ?? ''} onChange={(e) => handleNestedNumInput('muneca_biestiloidea', e.target.value, diametros, setDiametros)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '6px' }} />
                </div>
                {metodo === 'ISAK' && (
                  <>
                    <div>
                      <label htmlFor="anthropometry-diametros-biiliocrestal" style={{ fontSize: '12px', color: '#a4b0a8' }}>Biiliocrestal</label>
                      <input id="anthropometry-diametros-biiliocrestal" type="number" step="0.1" value={diametros.biiliocrestal ?? diametros.biliocrestal ?? ''} onChange={(e) => {
                        handleNestedNumInput('biiliocrestal', e.target.value, diametros, (newD) => {
                          setDiametros({ ...newD, biliocrestal: newD.biiliocrestal });
                        });
                      }} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '6px' }} />
                    </div>
                    <div>
                      <label htmlFor="anthropometry-diametros-biacromial" style={{ fontSize: '12px', color: '#a4b0a8' }}>Biacromial</label>
                      <input id="anthropometry-diametros-biacromial" type="number" step="0.1" value={diametros.biacromial ?? ''} onChange={(e) => handleNestedNumInput('biacromial', e.target.value, diametros, setDiametros)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '6px' }} />
                    </div>
                    <div>
                      <label htmlFor="anthropometry-diametros-transversal" style={{ fontSize: '12px', color: '#a4b0a8' }}>Transversal</label>
                      <input id="anthropometry-diametros-transversal" type="number" step="0.1" value={diametros.transversal ?? ''} onChange={(e) => handleNestedNumInput('transversal', e.target.value, diametros, setDiametros)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '6px' }} />
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* PESTAÑA 2: BALANCE Y MACROS */}
        {!computed && (
          <p role="status">Registra el peso, la estatura y la edad en años cumplidos para ver los resultados, guardar o descargar el informe.</p>
        )}

        {activeTab === 'macros' && computed && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '12px' }}>
              <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', padding: '10px', borderRadius: '8px' }}>
                <span style={{ fontSize: '12px', color: '#a4b0a8' }}>BMR (Gasto Basal)</span>
                <h4 style={{ margin: '4px 0 0', fontSize: '16px', color: '#91b6a1' }}>{computed.bmr} kcal</h4>
              </div>
              <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', padding: '10px', borderRadius: '8px' }}>
                <span style={{ fontSize: '12px', color: '#a4b0a8' }}>TDEE (Mantenimiento)</span>
                <h4 style={{ margin: '4px 0 0', fontSize: '16px', color: '#00ff99' }}>{computed.tdee} kcal</h4>
              </div>
              <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', padding: '10px', borderRadius: '8px' }}>
                <span style={{ fontSize: '12px', color: '#a4b0a8' }}>Ajuste Calórico (%)</span>
                <input
                  type="number"
                  value={ajusteCaloricoPct}
                  onChange={(e) => handleNumInput(e.target.value, setAjusteCaloricoPct)}
                  style={{ width: '100%', background: 'rgba(0,0,0,0.5)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '4px', color: 'white', padding: '4px 8px', marginTop: '4px' }}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
              <div>
                <label htmlFor="anthropometry-gProteinaKg" style={{ fontSize: '12px', color: '#3b82f6', fontWeight: 800 }}>PROTEÍNA (G / KG PESO)</label>
                <input id="anthropometry-gProteinaKg" type="number" step="0.1" value={gProteinaKg} onChange={(e) => handleNumInput(e.target.value, setGProteinaKg)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '8px' }} />
                <span style={{ fontSize: '12px', color: '#a4b0a8' }}>Total: {computed.macros?.proteina.grams}g ({computed.macros?.proteina.calories} kcal)</span>
              </div>
              <div>
                <label htmlFor="anthropometry-gGrasaKg" style={{ fontSize: '12px', color: '#f59e0b', fontWeight: 800 }}>GRASA (G / KG PESO)</label>
                <input id="anthropometry-gGrasaKg" type="number" step="0.1" value={gGrasaKg} onChange={(e) => handleNumInput(e.target.value, setGGrasaKg)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: 'white', padding: '8px' }} />
                <span style={{ fontSize: '12px', color: '#a4b0a8' }}>Total: {computed.macros?.grasa.grams}g ({computed.macros?.grasa.calories} kcal)</span>
              </div>
              <div>
                <label style={{ fontSize: '12px', color: '#10b981', fontWeight: 800 }}>CARBOHIDRATOS (RESTANTE)</label>
                <div style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', color: '#10b981', padding: '8px', fontWeight: 800 }}>
                  {computed.macros?.carbohidratos.gPerKg} g/kg ({computed.macros?.carbohidratos.grams}g)
                </div>
                <span style={{ fontSize: '12px', color: '#a4b0a8' }}>Total: {computed.macros?.carbohidratos.calories} kcal ({computed.macros?.carbohidratos.percentage}%)</span>
              </div>
            </div>

            <div style={{ background: 'rgba(145, 182, 161,0.08)', border: '1px solid rgba(145, 182, 161,0.2)', padding: '12px', borderRadius: '8px', textAlign: 'center', fontFamily: 'Inter, sans-serif' }}>
              <span style={{ fontSize: '12px', color: '#91b6a1', fontWeight: 800 }}>OBJETIVO DE LA DIETA: {computed.target_calorias} KCAL / DÍA</span>
            </div>

            {onOpenNutritionPlan && (
              <div style={{ display: 'flex', justifyContent: 'center', marginTop: '6px' }}>
                <button
                  type="button"
                  onClick={() => onOpenNutritionPlan(atleta, computed)}
                  style={{
                    width: '100%',
                    background: 'linear-gradient(135deg, rgba(145, 182, 161, 0.2) 0%, rgba(16, 185, 129, 0.2) 100%)',
                    border: '1px solid #91b6a1',
                    borderRadius: '8px',
                    color: '#91b6a1',
                    padding: '12px 18px',
                    fontSize: '12px',
                    fontWeight: 800,
                    fontFamily: "'Inter', sans-serif",
                    cursor: 'pointer',
                    boxShadow: 'none',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                  }}
                >
                  🥗 DISEÑAR PLAN DE ALIMENTACIÓN CON ESTOS MACROS ➔
                </button>
              </div>
            )}
          </div>
        )}

        {/* PESTAÑA 3: RESULTADOS Y SOMATOCARTA */}
        {activeTab === 'resultados' && computed && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px', width: '100%' }}>
              <div style={{ width: '100%', overflow: 'hidden' }}>
                {computed.somatotipo ? <SomatochartCanvas {...computed.somatotipo} /> : (
                  <p>Somatocarta pendiente. Completa los pliegues, los perímetros de brazo contraído y pantorrilla, y los diámetros de codo y rodilla.</p>
                )}
              </div>

              <div style={{ width: '100%', overflow: 'hidden' }}>
                <FourMassesPieChart
                  pesoTotal={computed.peso}
                  kgMusculo={computed.kg_musculo}
                  pctMusculo={computed.pct_musculo}
                  kgGrasa={computed.kg_grasa}
                  pctGrasa={computed.pct_grasa}
                  kgOseo={computed.kg_oseo}
                  pctOseo={computed.pct_oseo}
                  kgResidual={computed.kg_residual}
                  pctResidual={computed.pct_residual}
                  size={220}
                />
                {computed.kg_oseo == null && <p>Registra los diámetros de muñeca y rodilla para calcular la masa ósea.</p>}
              </div>
            </div>

            {/* Diagnóstico explicativo en el modal */}
            {computed.somatotipo && <div style={{ background: 'rgba(145, 182, 161, 0.05)', border: '1px solid rgba(145, 182, 161, 0.2)', borderRadius: '12px', padding: '14px' }}>
              <h4 style={{ margin: '0 0 6px', fontSize: '12px', fontWeight: 800, color: '#91b6a1', fontFamily: 'Inter, sans-serif' }}>
                💡 DIAGNÓSTICO DEL SOMATOTIPO PARA EL ATLETA:
              </h4>
              <p style={{ margin: 0, fontSize: '12px', color: 'rgba(255,255,255,0.85)', lineHeight: '1.5' }}>
                {getSomatotypeDiagnostic(
                  computed.somatotipo.endo,
                  computed.somatotipo.meso,
                  computed.somatotipo.ecto,
                  atleta.nombre
                )}
              </p>
            </div>}

            {/* Previsualización del PDF de 3 páginas en vivo */}
            <div style={{ background: '#334155', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '12px', padding: '16px', overflow: 'hidden' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                <span style={{ fontSize: '12px', color: '#cbd5e1', fontWeight: 800, fontFamily: "'Inter', sans-serif" }}>
                  📋 PREVISUALIZACIÓN EN VIVO DEL INFORME PDF (3 PÁGINAS)
                </span>
                <span style={{ fontSize: '12px', color: '#a4b0a8', fontStyle: 'italic', display: 'flex', alignItems: 'center', gap: '4px' }}>
                  👈 Desliza horizontalmente para ver el documento completo 👉
                </span>
              </div>
              <div style={{ width: '100%', overflowX: 'auto', WebkitOverflowScrolling: 'touch', paddingBottom: '8px' }}>
                <div style={{ minWidth: '794px' }}>
                  <AnthropometryReportPDF valoracion={computed} atletaNombre={atleta.nombre} trainerProfile={trainerProfile} />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Acciones del Modal por Pestaña */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '20px', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '16px' }}>
          {activeTab === 'medidas' && (
            <button onClick={() => setActiveTab('macros')} style={{ padding: '10px 18px', borderRadius: '8px', border: '1px solid rgba(145, 182, 161,0.4)', background: 'rgba(145, 182, 161,0.1)', color: '#91b6a1', fontWeight: 800, cursor: 'pointer', fontFamily: 'Inter, sans-serif', fontSize: '12px' }}>
              SIGUIENTE: BALANCE Y MACROS ➔
            </button>
          )}

          {activeTab === 'macros' && (
            <button onClick={() => setActiveTab('resultados')} style={{ padding: '10px 18px', borderRadius: '8px', border: '1px solid rgba(145, 182, 161,0.4)', background: 'rgba(145, 182, 161,0.1)', color: '#91b6a1', fontWeight: 800, cursor: 'pointer', fontFamily: 'Inter, sans-serif', fontSize: '12px' }}>
              SIGUIENTE: RESULTADOS & SOMATOCARTA ➔
            </button>
          )}

          {activeTab === 'resultados' && (
            <button onClick={handleDownloadPDF} disabled={!computed || downloadingPdf} style={{ padding: '10px 18px', borderRadius: '8px', border: '1px solid rgba(145, 182, 161,0.4)', background: 'rgba(145, 182, 161,0.1)', color: '#91b6a1', fontWeight: 800, cursor: 'pointer', fontFamily: 'Inter, sans-serif', fontSize: '12px' }}>
              {downloadingPdf ? 'GENERANDO PDF...' : '📄 DESCARGAR PDF MARCA BLANCA'}
            </button>
          )}

          {onOpenNutritionPlan && computed && (
            <button
              type="button"
              onClick={() => onOpenNutritionPlan(atleta, computed)}
              style={{
                padding: '10px 18px',
                borderRadius: '8px',
                border: '1px solid rgba(16, 185, 129, 0.4)',
                background: 'rgba(16, 185, 129, 0.15)',
                color: '#34d399',
                fontWeight: 800,
                cursor: 'pointer',
                fontFamily: 'Inter, sans-serif',
                fontSize: '12px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              🥗 DISEÑAR PLAN CON ESTOS MACROS ➔
            </button>
          )}

          <button onClick={handleSave} disabled={!computed || saving} style={{ padding: '10px 20px', borderRadius: '8px', border: 'none', background: 'var(--theme-primary)', color: '#000', fontWeight: 900, cursor: 'pointer', fontFamily: 'Inter, sans-serif', fontSize: '12px' }}>
            {saving ? 'GUARDANDO...' : '💾 GUARDAR VALORACIÓN'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default AnthropometryModal;
