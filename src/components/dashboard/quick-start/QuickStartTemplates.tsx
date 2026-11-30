import { useEffect, useState } from 'react';
import { useConfirm } from '../../../context/ConfirmDialogContext';
import { useModalA11y } from '../../../hooks/useModalA11y';
import {
  cloneTemplateDays, convertLocalDaysToTrainingDays, convertTrainingDaysToLocalDays,
  deleteAthleteTemplate, getAthleteTemplates, saveAthleteTemplate,
  type AthleteTemplate, type LocalDay,
} from '../../../lib/athleteTemplates';
import { mergeProtocolIntoExistingPlan } from '../../../lib/planMerger';
import { newDayId, newExerciseId, type ShowToast } from './quickStartPlan';
import { styles } from './quickStartStyles';
import { ROUTINE_TEMPLATES } from './routineTemplates';

interface Props {
  athleteId: string;
  days: LocalDay[];
  onApplyDays: (days: LocalDay[]) => void;
  showToast: ShowToast;
}

export function QuickStartTemplates({ athleteId, days, onApplyDays, showToast }: Props) {
  const confirm = useConfirm();
  // Estados para Plantillas Personales del Atleta
  const [athleteTemplates, setAthleteTemplates] = useState<AthleteTemplate[]>([]);
  const [saveTplModalOpen, setSaveTplModalOpen] = useState(false);

  const [pendingLoad, setPendingLoad] = useState<{ label: string; templateLocalDays: LocalDay[] } | null>(null);
  const pendingLoadDialogRef = useModalA11y<HTMLDivElement>({
    isOpen: !!pendingLoad,
    onClose: () => setPendingLoad(null),
  });
  const [tplName, setTplName] = useState('');
  const [tplDesc, setTplDesc] = useState('');

  useEffect(() => {
    setAthleteTemplates(getAthleteTemplates(athleteId));
  }, [athleteId]);

  const handleSaveAthleteTemplate = () => {
    if (!tplName.trim()) {
      showToast('Por favor, ingresa un nombre para tu plantilla.', 'error');
      return;
    }
    const hasExercise = days.some(d => d.exercises.some(e => e.nombre.trim() !== ''));
    if (!hasExercise) {
      showToast('Tu plantilla debe tener al menos un ejercicio con nombre.', 'error');
      return;
    }

    const saved = saveAthleteTemplate({
      athlete_id: athleteId,
      nombre: tplName,
      descripcion: tplDesc,
      days
    });

    if (!saved) {
      showToast('❌ No se pudo guardar la plantilla en este dispositivo (posiblemente sin espacio de almacenamiento). Intenta liberar espacio o probar de nuevo.', 'error');
      return;
    }

    setAthleteTemplates(getAthleteTemplates(athleteId));
    setSaveTplModalOpen(false);
    setTplName('');
    setTplDesc('');
    showToast('⭐ Plantilla personal guardada con éxito', 'success');
  };

  const handleLoadAthleteTemplate = (template: AthleteTemplate) => {
    const templateLocalDays = cloneTemplateDays(template.days);

    if (days.some(d => d.exercises.some(e => e.nombre.trim() !== ''))) {
      setPendingLoad({ label: `plantilla personal "${template.nombre}"`, templateLocalDays });
      return;
    }

    onApplyDays(templateLocalDays);
    showToast(`⭐ Plantilla personal "${template.nombre}" cargada`, 'success');
  };

  const handleDeleteAthleteTemplate = async (templateId: string, name: string) => {
    if (await confirm(`¿Eliminar la plantilla "${name}"?`, { title: 'Eliminar plantilla', confirmText: 'Eliminar', danger: true })) {
      if (!deleteAthleteTemplate(athleteId, templateId)) {
        showToast('No se pudo eliminar la plantilla de este dispositivo.', 'error');
        return;
      }
      setAthleteTemplates(getAthleteTemplates(athleteId));
      showToast('Plantilla eliminada', 'info');
    }
  };

  const handleLoadTemplate = (key: string) => {
    const template = ROUTINE_TEMPLATES[key];
    if (!template) return;

    const templateLocalDays: LocalDay[] = template.days.map((d) => ({
      id: newDayId(),
      name: d.name,
      exercises: d.exercises.map((e) => ({
        id: newExerciseId(),
        nombre: e.nombre,
        grupoMuscular: e.grupoMuscular,
        variables: {}
      }))
    }));

    if (days.some(d => d.exercises.some(e => e.nombre.trim() !== ''))) {
      setPendingLoad({ label: `rutina "${template.title}"`, templateLocalDays });
      return;
    }

    onApplyDays(templateLocalDays);
    showToast(`✅ Rutina "${template.title}" cargada con éxito`, 'success');
  };

  /** El usuario eligió fusionar: aplica el merge inteligente y cierra el diálogo. */
  const handleConfirmMergePending = () => {
    if (!pendingLoad) return;
    const existingTrainingDays = convertLocalDaysToTrainingDays(days);
    const templateTrainingDays = convertLocalDaysToTrainingDays(pendingLoad.templateLocalDays);
    const mergedTrainingDays = mergeProtocolIntoExistingPlan(templateTrainingDays, existingTrainingDays, true);
    onApplyDays(convertTrainingDaysToLocalDays(mergedTrainingDays));
    showToast(`⚡ ${pendingLoad.label} fusionada con tu plan actual`, 'success');
    setPendingLoad(null);
  };

  /** El usuario eligió reemplazar explícitamente: única vía que reemplaza el plan. */
  const handleConfirmReplacePending = () => {
    if (!pendingLoad) return;
    onApplyDays(pendingLoad.templateLocalDays);
    showToast(`✅ ${pendingLoad.label} cargada (plan anterior reemplazado)`, 'success');
    setPendingLoad(null);
  };

  const saveTemplateDialogRef = useModalA11y<HTMLDivElement>({
    isOpen: saveTplModalOpen,
    onClose: () => setSaveTplModalOpen(false),
  });

  return (
    <>
    {/* Plantillas de rutina preestablecidas */}
    <div style={{
      background: 'var(--theme-badge-bg)',
      border: '1px solid var(--theme-border)',
      borderRadius: '12px',
      padding: '14px',
      marginBottom: '16px'
    }}>
      <span style={{
        display: 'block',
        fontSize: '12px',
        fontWeight: 700,
        color: 'var(--theme-primary)',
        textTransform: 'none',
        fontFamily: "'Inter', sans-serif",
        letterSpacing: '0',
        marginBottom: '10px'
      }}>
        Cargar Rutina Preestablecida (Bases)
      </span>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {Object.entries(ROUTINE_TEMPLATES).map(([key, template]) => (
          <button
            key={key}
            type="button"
            onClick={() => handleLoadTemplate(key)}
            style={{
              background: 'rgba(255, 255, 255, 0.02)',
              border: '1px solid var(--theme-border)',
              borderRadius: '8px',
              color: 'rgba(255, 255, 255, 0.8)',
              padding: '8px 14px',
              fontSize: '12px',
              fontWeight: 600,
              fontFamily: "'Inter', sans-serif",
              cursor: 'pointer',
              transition: 'all 0.3s ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'rgba(255,255,255,0.08)';
              e.currentTarget.style.color = 'white';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'rgba(255,255,255,0.04)';
              e.currentTarget.style.color = 'rgba(255,255,255,0.8)';
            }}
          >
            {template.title}
          </button>
        ))}
      </div>
    </div>

    {/* Mis Plantillas Personales Guardadas */}
    <div style={{
      background: 'rgba(255, 255, 255, 0.02)',
      border: '1px solid var(--theme-border)',
      borderRadius: '12px',
      padding: '14px',
      marginBottom: '20px'
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
        <span style={{
          fontSize: '12px',
          fontWeight: 700,
          color: '#38bdf8',
          textTransform: 'none',
          fontFamily: "'Inter', sans-serif",
          letterSpacing: '0'
        }}>
          Mis Plantillas Personales ({athleteTemplates.length})
        </span>
        <button
          type="button"
          onClick={() => setSaveTplModalOpen(true)}
          style={{
            background: 'rgba(56, 189, 248, 0.1)',
            border: '1px solid rgba(56, 189, 248, 0.3)',
            borderRadius: '6px',
            color: '#38bdf8',
            padding: '4px 10px',
            fontSize: '12px',
            fontWeight: 700,
            fontFamily: "'Inter', sans-serif",
            cursor: 'pointer'
          }}
        >
          + Guardar Plan Actual como Plantilla
        </button>
      </div>

      {athleteTemplates.length === 0 ? (
        <p style={{ fontSize: '12px', color: '#a4b0a8', margin: 0 }}>
          No tienes plantillas personales guardadas aún. Puedes guardar tu rutina actual usando el botón superior.
        </p>
      ) : (
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {athleteTemplates.map((tpl) => (
            <div
              key={tpl.id}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                background: '#1a211e',
                border: '1px solid rgba(56, 189, 248, 0.3)',
                borderRadius: '8px',
                padding: '4px 8px 4px 12px'
              }}
            >
              <button
                type="button"
                onClick={() => handleLoadAthleteTemplate(tpl)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'white',
                  fontSize: '12px',
                  fontWeight: 600,
                  fontFamily: "'Inter', sans-serif",
                  cursor: 'pointer',
                  padding: 0
                }}
              >
                ⭐ {tpl.nombre} ({tpl.dias_semana}d)
              </button>
              <button
                type="button"
                onClick={() => handleDeleteAthleteTemplate(tpl.id, tpl.nombre)}
                title="Eliminar plantilla"
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#f87171',
                  cursor: 'pointer',
                  fontSize: '12px',
                  padding: '0 2px'
                }}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
    </div>

      {/* Modal: Guardar Plantilla Personal */}
      {saveTplModalOpen && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0,0,0,0.8)',
          backdropFilter: 'none',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '20px'
        }}>
          <div ref={saveTemplateDialogRef} role="dialog" aria-modal="true" aria-label="Guardar como Plantilla Personal" style={{
            background: '#1a211e',
            border: '1px solid var(--theme-border)',
            borderRadius: '16px',
            padding: '24px',
            maxWidth: '420px',
            width: '100%',
            color: 'white'
          }}>
            <h3 style={{ fontFamily: "'Inter', sans-serif", fontSize: '16px', margin: '0 0 12px 0', color: '#38bdf8' }}>
              ⭐ Guardar como Plantilla Personal
            </h3>
            <p style={{ fontSize: '12px', color: '#a4b0a8', margin: '0 0 16px 0' }}>
              Guarda tus días y ejercicios actuales como una plantilla reutilizable para futuros planes.
            </p>
            <div style={{ marginBottom: '12px' }}>
              <label htmlFor="quick-start-template-name" style={styles.label}>Nombre de la Plantilla</label>
              <input
                type="text"
                id="quick-start-template-name"
                placeholder="Ej: Rutina Fuerza 4 Días"
                value={tplName}
                onChange={(e) => setTplName(e.target.value)}
                style={styles.input}
              />
            </div>
            <div style={{ marginBottom: '20px' }}>
              <label htmlFor="quick-start-template-description" style={styles.label}>Descripción (Opcional)</label>
              <input
                type="text"
                id="quick-start-template-description"
                placeholder="Ej: Enfocado en hipertrofia y piernas"
                value={tplDesc}
                onChange={(e) => setTplDesc(e.target.value)}
                style={styles.input}
              />
            </div>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={() => setSaveTplModalOpen(false)}
                style={{
                  background: 'rgba(255,255,255,0.06)',
                  border: '1px solid rgba(255,255,255,0.1)',
                  color: 'white',
                  borderRadius: '8px',
                  padding: '8px 16px',
                  fontSize: '12px',
                  cursor: 'pointer'
                }}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveAthleteTemplate}
                style={{
                  background: 'var(--theme-btn-gradient)',
                  border: 'none',
                  color: 'white',
                  borderRadius: '8px',
                  padding: '8px 16px',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                Guardar Plantilla
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: decidir qué hacer con un plan en progreso al cargar plantilla/rutina.
          A diferencia del confirm() de 2 vías que reemplazaba antes, acá cerrar el
          diálogo (backdrop, Escape, botón "Cancelar") NO tiene ningún efecto sobre
          `days` -- solo "Fusionar" y "Reemplazar" lo modifican, cada uno de forma explícita. */}
      {pendingLoad && (
        <div
          role="presentation"
          onClick={(e) => { if (e.target === e.currentTarget) setPendingLoad(null); }}
          style={{
            position: 'fixed',
            top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(0,0,0,0.8)',
            backdropFilter: 'none',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '20px'
          }}
        >
          <div
            ref={pendingLoadDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="pending-load-title"
            aria-describedby="pending-load-message"
            tabIndex={-1}
            style={{
              background: '#1a211e',
              border: '1px solid var(--theme-border)',
              borderRadius: '16px',
              padding: '24px',
              maxWidth: '440px',
              width: '100%',
              color: 'white'
            }}
          >
            <h3 id="pending-load-title" style={{ fontFamily: "'Inter', sans-serif", fontSize: '16px', margin: '0 0 12px 0', color: '#38bdf8' }}>
              Ya tenés un plan en progreso
            </h3>
            <p id="pending-load-message" style={{ fontSize: '13px', color: 'rgba(255,255,255,0.75)', lineHeight: 1.5, margin: '0 0 20px 0' }}>
              Vas a cargar la {pendingLoad.label}. Tu plan actual tiene días y ejercicios cargados — elegí qué hacer, o cerrá este diálogo para no cambiar nada.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <button
                type="button"
                onClick={handleConfirmMergePending}
                style={{
                  background: 'var(--theme-btn-gradient)',
                  border: 'none', color: 'white', borderRadius: '10px',
                  padding: '12px 16px', fontSize: '13px', fontWeight: 700, cursor: 'pointer',
                  textAlign: 'left'
                }}
              >
                ⚡ Fusionar Inteligente
                <div style={{ fontSize: '12px', fontWeight: 400, opacity: 0.85, marginTop: '2px' }}>
                  Conserva la configuración de series de tu plan actual por grupo muscular.
                </div>
              </button>
              <button
                type="button"
                onClick={handleConfirmReplacePending}
                style={{
                  background: 'rgba(239, 68, 68, 0.12)',
                  border: '1px solid rgba(239, 68, 68, 0.35)', color: '#fca5a5', borderRadius: '10px',
                  padding: '12px 16px', fontSize: '13px', fontWeight: 700, cursor: 'pointer',
                  textAlign: 'left'
                }}
              >
                🔄 Reemplazar Plan
                <div style={{ fontSize: '12px', fontWeight: 400, opacity: 0.85, marginTop: '2px' }}>
                  Descarta tu plan actual por completo y empieza desde la plantilla.
                </div>
              </button>
              <button
                type="button"
                onClick={() => setPendingLoad(null)}
                style={{
                  background: 'transparent',
                  border: '1px solid var(--theme-border)', color: '#a4b0a8', borderRadius: '10px',
                  padding: '10px 16px', fontSize: '12px', fontWeight: 600, cursor: 'pointer',
                  marginTop: '4px'
                }}
              >
                Cancelar (no cambiar nada)
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
