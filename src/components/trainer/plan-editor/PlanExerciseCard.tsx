import type { ReactNode } from 'react';
import { InfoTooltip } from '../../common/InfoTooltip';
import type { EjercicioGlobal, Exercise } from '../../../types/database.types';
import { PlanExerciseNameField } from './PlanExerciseNameField';
import { PlanExercisePrescription, type PlanPrescriptionContext } from './PlanExercisePrescription';

export type ExerciseMediaField = 'image_url' | 'gif_url';

interface Props {
  ex: Exercise;
  dayId: string;
  index: number;
  tag?: string;
  isFirstInBlock: boolean;
  globalCatalog: EjercicioGlobal[];
  loadingCatalog: boolean;
  onSearchExercises: () => void;
  prescription: PlanPrescriptionContext;
  progressionOpen: boolean;
  hasProgressionHistory: boolean;
  supersetPicker: ReactNode;
  onField: (field: keyof Exercise, value: string) => void;
  onVariable: (id: string, value: string) => void;
  onFile: (field: ExerciseMediaField, file: File | null) => void;
  onToggleProgression: () => void;
  onSelectProgression: (template: string) => void;
  onRevertProgression: () => void;
  onRemove: () => void;
}

export function PlanExerciseCard({
  ex, dayId, index, tag, isFirstInBlock, globalCatalog, loadingCatalog, onSearchExercises, prescription,
  progressionOpen, hasProgressionHistory, supersetPicker,
  onField, onVariable, onFile, onToggleProgression, onSelectProgression, onRevertProgression, onRemove,
}: Props) {
  const isBlocked = Boolean(ex.block_id && tag);
  const hasStatic = Boolean(ex.image_url);
  const hasAnimated = Boolean(ex.gif_url);
  const imageUrl = navigator.onLine ? (ex.image_url || ex.gif_url) : (ex.gif_url || ex.image_url);

  return (
    <div
      className="exercise-card"
      data-exercise-id={ex.id}
      data-day-id={dayId}
      style={{
        border: isBlocked ? '1px solid rgba(145, 182, 161, 0.35)' : undefined,
        boxShadow: isBlocked ? '0 0 15px rgba(145, 182, 161, 0.08)' : undefined,
        borderRadius: isFirstInBlock ? '0 0 14px 14px' : undefined
      }}
    >
      <div className="exercise-header">
        <div className="exercise-checkbox client-only-checkbox" data-ex-id={ex.id} data-day-id={dayId}></div>
        <PlanExerciseNameField ex={ex} dayId={dayId} index={index} tag={tag} globalCatalog={globalCatalog}
          loadingCatalog={loadingCatalog} onSearch={onSearchExercises} onChange={onField} />
        <div className="img-zone">
          <div className="img-preview-container">
            {imageUrl ? (
              <img
                className="exercise-media img-preview"
                src={imageUrl}
                alt="preview"
                style={{ display: 'block' }}
              />
            ) : (
              <div className="img-placeholder-wrapper" style={{ display: 'flex' }}>
                <div className="img-placeholder">📷 Sin imagen</div>
              </div>
            )}
          </div>

          <button
            type="button"
            className="img-upload-label"
            onClick={() => {
              const el = document.getElementById(`img-file-${ex.id}`);
              if (el) el.click();
            }}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg> Subir foto {hasStatic ? '(Listo)' : ''}
          </button>

          <button
            type="button"
            className="gif-upload-label"
            onClick={() => {
              const el = document.getElementById(`gif-file-${ex.id}`);
              if (el) el.click();
            }}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="2" width="20" height="20" rx="2" ry="2"/><line x1="7" y1="2" x2="7" y2="22"/><line x1="17" y1="2" x2="17" y2="22"/><line x1="2" y1="12" x2="22" y2="12"/><line x1="2" y1="7" x2="7" y2="7"/><line x1="2" y1="17" x2="7" y2="17"/><line x1="17" y1="17" x2="22" y2="17"/><line x1="17" y1="7" x2="22" y2="7"/></svg> Animación Offline {hasAnimated ? '(Listo)' : ''}
          </button>

          <input
            type="file"
            id={`img-file-${ex.id}`}
            accept="image/png, image/jpeg"
            onChange={(e) => onFile('image_url', e.target.files?.[0] ?? null)}
            style={{ display: 'none' }}
          />

          <input
            type="file"
            id={`gif-file-${ex.id}`}
            accept="image/gif"
            onChange={(e) => onFile('gif_url', e.target.files?.[0] ?? null)}
            style={{ display: 'none' }}
          />
        </div>
      </div>
      <PlanExercisePrescription {...prescription} ex={ex} dayId={dayId} onChangeVariable={onVariable} onChangeGroup={value => onField('grupo_muscular', value)} />

      <div className="video-link-item">
        <label htmlFor={`input-video-${dayId}-${ex.id}`} style={{ display: 'flex', alignItems: 'center', fontSize: '0.8rem', fontWeight: 600, color: 'var(--text2)', marginBottom: '4px', cursor: 'pointer' }}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: '5px', verticalAlign: '-1px' }}>
            <path d="M23 7l-7 5 7 5V7z"></path>
            <rect x="1" y="5" width="15" height="14" rx="2" ry="2"></rect>
          </svg>
          Video explicativo (URL)
          <InfoTooltip title="Video Explicativo" body="Enlace directo a un video de YouTube o Google Drive que muestre la técnica correcta del ejercicio. El atleta podrá verlo directamente desde su panel de entrenamiento para asegurar una ejecución segura." />
        </label>
        <input
          id={`input-video-${dayId}-${ex.id}`}
          type="text"
          className="video-url-input"
          value={ex.video_url || ''}
          onChange={(e) => onField('video_url', e.target.value)}
          placeholder="Pega enlace de Drive o YouTube"
          style={{ width: '100%', marginBottom: '8px' }}
        />
        {ex.video_url && (
          <a
            href={ex.video_url}
            target="_blank"
            rel="noopener noreferrer"
            style={{ display: 'inline-flex', alignItems: 'center', padding: '8px 12px', background: 'rgba(59, 130, 246, 0.12)', borderRadius: '40px', color: '#60a5fa', textDecoration: 'none', fontWeight: 600, textAlign: 'center', border: '1px solid rgba(59, 130, 246, 0.35)', transition: 'all 0.3s ease', fontSize: '12px', fontFamily: "'Inter',sans-serif", textTransform: 'none', letterSpacing: '0' }}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: '5px', verticalAlign: '-1px' }}>
              <path d="M23 7l-7 5 7 5V7z"></path>
              <rect x="1" y="5" width="15" height="14" rx="2" ry="2"></rect>
            </svg>
            Ver video
          </a>
        )}
        <br />
        <small style={{ display: 'inline-flex', alignItems: 'center', marginTop: '6px', color: 'var(--text3)', fontSize: '0.7rem' }}>
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: '4px', flexShrink: 0, verticalAlign: '-1px' }}>
            <path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A5 5 0 0 0 8 8c0 1 .3 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"></path>
            <path d="M9 18h6"></path>
            <path d="M10 22h4"></path>
          </svg>
          Si el video no se abre, mantén presionado el enlace y selecciona "Abrir en navegador".
        </small>
      </div>

      <div className="description-link-item" style={{ marginTop: '10px' }}>
        <label htmlFor={`input-desc-${dayId}-${ex.id}`} style={{ display: 'flex', alignItems: 'center', fontSize: '0.8rem', fontWeight: 600, color: 'var(--text2)', marginBottom: '4px', cursor: 'pointer' }}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: '5px', verticalAlign: '-1px' }}>
            <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path>
            <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path>
          </svg>
          Guía de ejecución teórica
          <InfoTooltip title="Guía de Ejecución" body="Instrucciones escritas detalladas sobre cómo realizar el ejercicio paso a paso. Incluye indicaciones posturales, respiración, errores comunes a evitar y tips de activación muscular. El atleta las verá en su panel de entrenamiento." />
        </label>
        <textarea
          id={`input-desc-${dayId}-${ex.id}`}
          className="exercise-description-input"
          value={ex.description || ''}
          onChange={(e) => onField('description', e.target.value)}
          placeholder="Escribe aquí las indicaciones paso a paso de cómo realizar el ejercicio..."
          rows={3}
          style={{ width: '100%', padding: '8px 12px', border: '1px solid var(--border2)', background: 'rgba(255,255,255,0.03)', color: 'white', borderRadius: '12px', fontSize: '0.8rem', fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif", resize: 'vertical', transition: 'border-color 0.2s' }}
        />
      </div>

      <div className="progression-notes-item" style={{ marginTop: '10px' }}>
        <label htmlFor={`input-prog-${dayId}-${ex.id}`} style={{ display: 'flex', alignItems: 'center', fontSize: '0.8rem', fontWeight: 600, color: 'var(--text2)', marginBottom: '4px', cursor: 'pointer' }}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: '5px', verticalAlign: '-1px' }}>
            <line x1="18" y1="20" x2="18" y2="10"></line>
            <line x1="12" y1="20" x2="12" y2="4"></line>
            <line x1="6" y1="20" x2="6" y2="14"></line>
          </svg>
          Notas de progresión y bloques (Automático/Manual)
          <InfoTooltip title="Notas de Progresión" body="Escribe aquí las pautas de progresión de volumen o carga a lo largo de las semanas. El sistema de automatización escribirá aquí directamente para no interferir con la técnica de ejecución de arriba." />
        </label>
        <textarea
          id={`input-prog-${dayId}-${ex.id}`}
          className="exercise-progression-notes-input"
          value={ex.progression_notes || ''}
          onChange={(e) => onField('progression_notes', e.target.value)}
          placeholder="Ej: Sem 1: Peso base 3x10. Sem 2: +2.5kg 3x9... O deja que la automatización genere la pauta."
          rows={3}
          style={{ width: '100%', padding: '8px 12px', border: '1px solid var(--border2)', background: 'rgba(255,255,255,0.03)', color: 'white', borderRadius: '12px', fontSize: '0.8rem', fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif", resize: 'vertical', transition: 'border-color 0.2s' }}
        />
      </div>

      <div className="exercise-actions" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
        {/* Smart Block Builder */}
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <button
              type="button"
              onClick={onToggleProgression}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: '5px',
                padding: '6px 12px', borderRadius: '8px',
                background: progressionOpen ? 'rgba(249, 115, 22, 0.15)' : 'rgba(255,255,255,0.04)',
                border: `1px solid ${progressionOpen ? 'rgba(249, 115, 22, 0.4)' : 'rgba(255,255,255,0.08)'}`,
                color: progressionOpen ? 'var(--theme-primary)' : '#a4b0a8',
                fontSize: '12px', fontWeight: 700, fontFamily: "'Inter', sans-serif",
                cursor: 'pointer', transition: 'all 0.2s', textTransform: 'none', letterSpacing: '0'
              }}
            >
              ⚙️ Progresión
            </button>
            <InfoTooltip title="Definir Progresión" body="Configura una estrategia de periodización científica (lineal, doble, ondulante, descarga). El Smart Coach usará esta estrategia junto con los registros del atleta para guiarlo e indicarle cuándo debe subir o mantener la carga." size={14} />

            {progressionOpen && (
              <div style={{
                position: 'absolute', bottom: '100%', left: 0, marginBottom: '6px',
                background: 'linear-gradient(165deg, rgba(20,20,24,0.98), rgba(12,12,16,0.99))',
                backdropFilter: 'none', WebkitBackdropFilter: 'none',
                border: '1px solid rgba(255,255,255,0.12)', borderRadius: '12px',
                padding: '8px', minWidth: '220px', zIndex: 100,
                boxShadow: 'none',
                animation: 'fadeIn 0.15s ease'
              }}>
                <div style={{ fontSize: '12px', color: '#a4b0a8', fontWeight: 700, fontFamily: "'Inter', sans-serif", padding: '4px 8px', textTransform: 'none', letterSpacing: '0' }}>PLANTILLAS DE PROGRESIÓN</div>
                {[
                  { id: 'linear', label: '📈 Progresión Lineal', sub: 'Fuerza / Hipertrofia · 4 sem' },
                  { id: 'double', label: '🔁 Progresión Doble', sub: 'Volumen → Carga · 4 sem' },
                  { id: 'undulating', label: '🌊 Ondulante', sub: 'Fuerza + Hipertrofia alterno' },
                  { id: 'deload', label: '💤 Descarga (Deload)', sub: 'Recuperación activa · 1 sem' },
                ].map(t => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onSelectProgression(t.id)}
                    style={{
                      display: 'block', width: '100%', textAlign: 'left',
                      padding: '8px 10px', borderRadius: '8px',
                      background: 'transparent', border: 'none',
                      color: 'rgba(255,255,255,0.85)', cursor: 'pointer',
                      transition: 'background 0.15s', fontSize: '12px'
                    }}
                    onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.06)')}
                    onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                  >
                    <div style={{ fontWeight: 600 }}>{t.label}</div>
                    <div style={{ fontSize: '12px', color: '#a4b0a8', marginTop: '2px' }}>{t.sub}</div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Botón de Deshacer/Revertir */}
          {hasProgressionHistory && (
            <button
              type="button"
              onClick={onRevertProgression}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: '4px',
                padding: '6px 12px', borderRadius: '8px',
                background: 'var(--color-danger-light)',
                border: '1px solid rgba(239, 68, 68, 0.35)',
                color: 'var(--color-danger)',
                fontSize: '12px', fontWeight: 700, fontFamily: "'Inter', sans-serif",
                cursor: 'pointer', transition: 'all 0.2s', textTransform: 'none', letterSpacing: '0'
              }}
            >
              ↩️ Revertir
            </button>
          )}
          {supersetPicker}
        </div>
        <button
          type="button"
          className="btn-sm btn-rem-ex"
          onClick={onRemove}
        >
          ❌ Eliminar ejercicio
        </button>
      </div>
    </div>
  );
}
