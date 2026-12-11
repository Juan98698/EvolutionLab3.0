import { useMemo, useState } from 'react';
import { filterExercisesByQuery } from '../../../lib/exerciseSearch';
import { isFunctionalExercise } from '../../../lib/exerciseUtils';
import type { EjercicioGlobal, Exercise } from '../../../types/database.types';

interface Props {
  ex: Exercise;
  dayId: string;
  index: number;
  tag?: string;
  globalCatalog: EjercicioGlobal[];
  loadingCatalog: boolean;
  onSearch: () => void;
  onChange: (field: keyof Exercise, value: string) => void;
}

export function PlanExerciseNameField({ ex, dayId, index, tag, globalCatalog, loadingCatalog, onSearch, onChange }: Props) {
  const [focused, setFocused] = useState(false);
  const suggestions = useMemo(() => focused ? filterExercisesByQuery(globalCatalog, ex.nombre || '', 25) : [], [focused, globalCatalog, ex.nombre]);

  return (
    <div
      className="exercise-name"
      role="group"
      aria-label="Nombre y catálogo del ejercicio"
      style={{ display: 'flex', flexDirection: 'column', gap: '4px', position: 'relative' }}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        {tag && (
          <span style={{
            fontSize: '12px',
            fontWeight: 800,
            fontFamily: "'Inter', sans-serif",
            color: '#91b6a1',
            background: 'rgba(145, 182, 161, 0.15)',
            border: '1px solid rgba(145, 182, 161, 0.4)',
            padding: '2px 8px',
            borderRadius: '8px',
            flexShrink: 0
          }}>
            ⚡ {tag}
          </span>
        )}
        <input
          id={`ex-name-${dayId}-${ex.id}`}
          aria-label={`Nombre del ejercicio ${index + 1}`}
          type="text"
          className="exercise-name-input"
          value={ex.nombre}
          onChange={e => onChange('nombre', e.target.value)}
          onFocus={() => { setFocused(true); onSearch(); }}
          placeholder={`Ejercicio ${index + 1}`}
          style={{ width: '100%' }}
          autoComplete="off"
        />
      </div>

      {focused && loadingCatalog && suggestions.length === 0 && <span role="status">Cargando sugerencias de ejercicios…</span>}

      {/* Dropdown de Sugerencias Visuales */}
      {suggestions.length > 0 && (
        <div style={{
          position: 'absolute',
          top: '100%',
          left: 0,
          width: '100%',
          maxHeight: '260px',
          overflowY: 'auto',
          background: '#0c0f17',
          border: '1px solid rgba(255, 255, 255, 0.12)',
          borderRadius: '12px',
          boxShadow: 'none',
          zIndex: 9999,
          marginTop: '4px',
          padding: '4px',
          display: 'flex',
          flexDirection: 'column',
          gap: '2px'
        }}>
          {suggestions.map((sug, sugIdx) => (
            <button
              key={sug.id || `sug_${sugIdx}_${sug.nombre}`}
              type="button"
              onMouseDown={e => e.preventDefault()}
              onClick={() => {
                onChange('nombre', sug.nombre);
                setFocused(false);
              }}
              style={{
                width: '100%',
                textAlign: 'left',
                font: 'inherit',
                border: 'none',
                background: 'transparent',
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '8px 12px',
                borderRadius: '8px',
                cursor: 'pointer',
                transition: 'background 0.2s ease',
                color: 'white',
                fontSize: '12px'
              }}
              onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(255, 255, 255, 0.06)'}
              onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
            >
              {/* Miniatura de la Imagen */}
              <div style={{
                width: '36px',
                height: '36px',
                borderRadius: '6px',
                overflow: 'hidden',
                background: '#04070e',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                border: '1px solid rgba(255, 255, 255, 0.08)'
              }}>
                {sug.imagen_url ? (
                  <img src={sug.imagen_url} alt={sug.nombre} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <span style={{ fontSize: '14px' }}>💪</span>
                )}
              </div>

              {/* Nombre y Grupo Muscular */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', flexGrow: 1, textAlign: 'left' }}>
                <span style={{ fontWeight: 'bold' }}>{sug.nombre}</span>
                <span style={{ fontSize: '12px', color: 'var(--theme-primary, #91b6a1)', textTransform: 'none', letterSpacing: '0' }}>
                  {sug.grupo_muscular}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}
      {isFunctionalExercise(ex) && (
        <span style={{ fontSize: '12px', color: '#60a5fa', background: 'rgba(59, 130, 246, 0.12)', border: '1px solid rgba(59, 130, 246, 0.3)', padding: '2px 8px', borderRadius: '4px', fontFamily: "'Inter', sans-serif", textTransform: 'none', letterSpacing: '0', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
          ⚡ EJERCICIO FUNCIONAL / WOD
        </span>
      )}
      {ex.nombre_original && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '2px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '12px', color: 'var(--theme-primary)', background: 'rgba(249, 115, 22, 0.1)', border: '1px solid rgba(249, 115, 22, 0.3)', padding: '2px 8px', borderRadius: '4px', fontFamily: "'Inter', sans-serif", textTransform: 'none', letterSpacing: '0', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
            Vinculado a: {ex.nombre_original}
          </span>
          <button
            type="button"
            onClick={() => onChange('nombre_original', '')}
            title="Desvincular del ejercicio global"
            style={{ background: 'none', border: 'none', color: 'var(--color-danger)', fontSize: '12px', cursor: 'pointer', padding: '0 4px', display: 'flex', alignItems: 'center', fontFamily: "'Inter', sans-serif", fontWeight: 'bold' }}
          >
            ✕ Desvincular
          </button>
        </div>
      )}
    </div>
  );
}
