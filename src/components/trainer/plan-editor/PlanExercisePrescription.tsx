import { InfoTooltip } from '../../common/InfoTooltip';
import ReasoningTooltip, { buildLoadReasoningSteps, buildVolumeReasoningSteps } from '../../common/ReasoningTooltip';
import { getPrescribedLoadDetailed, mapExerciseToLiftKey } from '../../../lib/periodizationEngine';
import { getStrengthThreshold, evaluateStrengthVolumeDetailed, detectPatternFromExerciseName } from '../../../lib/strengthThresholds';
import { getThresholdsForMuscleGroup } from '../../../lib/volumeThresholds';
import { isFunctionalExercise, getFunctionalVariableLabel, getFunctionalVariablePlaceholder } from '../../../lib/exerciseUtils';
import type { Exercise, GlobalVariable, PeriodizationConfig } from '../../../types/database.types';

export interface PlanPrescriptionContext {
  globalVariables: GlobalVariable[];
  periodizationConfig?: PeriodizationConfig;
  weeklyVolume: Record<string, number>;
  weeklyTargets: Record<string, number>;
}

interface Props extends PlanPrescriptionContext {
  ex: Exercise;
  dayId: string;
  onChangeVariable: (id: string, value: string) => void;
  onChangeGroup: (value: string) => void;
}

export function PlanExercisePrescription({ ex, dayId, globalVariables, periodizationConfig, weeklyVolume, weeklyTargets, onChangeVariable, onChangeGroup }: Props) {
  const isFunc = isFunctionalExercise(ex);

  return (
    <>
      <div className="variables-row">
        {globalVariables.map(v => {
          const val = ex.variables[v.id] ?? '';
          const uniqueVarInputId = `var-input-${dayId}-${ex.id}-${v.id.trim().replace(/\s+/g, '-')}`;
          const displayLabel = getFunctionalVariableLabel(v.id, v.label, isFunc);
          const displayPlaceholder = getFunctionalVariablePlaceholder(v.id, v.defaultValue, isFunc);

          // ─── ReasoningTooltip para el campo Peso ────────
          const isPesoField = v.id === 'peso';
          const isAutoWeight = !isFunc && isPesoField && typeof val === 'string' && val.startsWith('🤖');

          let loadPrescriptionSteps = null;
          let loadSource = '';
          let loadResult = '';
          if (isAutoWeight) {
            try {
              const normName = (ex.nombre || '').toLowerCase().trim();
              const marcas = periodizationConfig?.marcas_1rm || {};
              let oneRM = marcas[normName];
              if (!oneRM) {
                const alias = mapExerciseToLiftKey(normName);
                if (alias) oneRM = marcas[alias];
              }
              const repsStr = ex.variables?.['repeticiones'] || '';
              const repsMatch = repsStr.match(/\d+/);
              const reps = repsMatch ? parseInt(repsMatch[0], 10) : 0;
              const rirStr = ex.variables?.['rir'] || '0';
              const rirMatch = rirStr.match(/\d+/);
              const targetRIR = rirMatch ? parseFloat(rirMatch[0]) : 0;
              if (oneRM && oneRM > 0 && reps > 0) {
                const formula = periodizationConfig?.formula_preferida || 'epley';
                const rounding = periodizationConfig?.redondeo_peso || 2.5;
                const lp = getPrescribedLoadDetailed(oneRM, reps, targetRIR, formula, rounding);
                loadPrescriptionSteps = buildLoadReasoningSteps(lp);
                loadSource = lp.source;
                loadResult = `${lp.weight} kg`;
              }
            } catch { /* silencioso */ }
          }

          const inputEl = (
            <input
              id={uniqueVarInputId}
              type="text"
              className="var-input"
              value={val}
              onChange={(e) => onChangeVariable(v.id, e.target.value)}
              placeholder={displayPlaceholder}
            />
          );

          return (
            <div key={v.id} className="var-item">
              <label htmlFor={uniqueVarInputId} style={{ color: isFunc ? '#60a5fa' : undefined }}>
                {displayLabel}
              </label>
              {isAutoWeight && loadPrescriptionSteps ? (
                <ReasoningTooltip
                  trigger={inputEl}
                  title="Peso Sugerido"
                  steps={loadPrescriptionSteps}
                  source={loadSource}
                  result={loadResult}
                  confidence="high"
                />
              ) : inputEl}
            </div>
          );
        })}
      </div>

      {/* Grupo Muscular selector */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px', marginBottom: '4px', flexWrap: 'wrap' }}>
        <label htmlFor={`select-muscle-${dayId}-${ex.id}`} style={{ fontSize: 'var(--text-label-size)', fontWeight: 'var(--text-label-weight)', color: 'var(--text-label-color)', fontFamily: 'var(--text-label-family)', letterSpacing: 'var(--text-label-spacing)', whiteSpace: 'nowrap', cursor: 'pointer' }}>GRUPO MUSC.</label>
        <select
          id={`select-muscle-${dayId}-${ex.id}`}
          value={ex.grupo_muscular || ''}
          onChange={(e) => onChangeGroup(e.target.value)}
          style={{
            flex: 1, maxWidth: '180px',
            background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: '6px', color: 'white', padding: '4px 8px', fontSize: '12px'
          }}
        >
          <option value="" style={{ background: '#121716' }}>Sin asignar</option>
          {['Pecho', 'Espalda', 'Cuádriceps', 'Isquiosurales', 'Hombros', 'Bíceps', 'Tríceps', 'Core', 'Glúteos', 'Pantorrillas', 'Cardio'].map(g => (
            <option key={g} value={g} style={{ background: '#121716' }}>{g}</option>
          ))}
        </select>
        <InfoTooltip title="Grupo Muscular" body="Asigna el grupo muscular principal de este ejercicio. Se usa para calcular el gráfico de simetría y distribución de volumen del día de entrenamiento." size={14} />

        {/* Inline Volume Status */}
        {(() => {
          const isStrength = periodizationConfig?.objetivo === 'fuerza';
          if (isStrength) {
            const pattern = detectPatternFromExerciseName(ex.nombre || '');
            if (!pattern) {
              return (
                <div style={{
                  fontSize: '12px', fontWeight: 600, color: '#a4b0a8',
                  background: 'rgba(255,255,255,0.05)', padding: '2px 8px',
                  borderRadius: '12px', border: '1px solid rgba(255,255,255,0.1)',
                  display: 'flex', alignItems: 'center', gap: '4px'
                }}>
                  <span>Auxiliar (Sin patrón de fuerza)</span>
                </div>
              );
            }

            const threshold = getStrengthThreshold(pattern, periodizationConfig?.nivel_atleta || 'intermedio');
            const currentTotal = weeklyVolume[pattern] || 0;
            const customTarget = weeklyTargets[pattern];
            const evalDetailed = evaluateStrengthVolumeDetailed(pattern, currentTotal, periodizationConfig?.nivel_atleta || 'intermedio');
            const { status } = evalDetailed;

            let badgeColor = '';
            if (status === 'danger') badgeColor = 'var(--color-danger)';
            else if (status === 'optimal') badgeColor = 'var(--color-success)';
            else if (status === 'warning') badgeColor = 'var(--color-warning)';
            else if (status === 'building') badgeColor = '#facc15';
            else badgeColor = '#a4b0a8';

            let indicator = '';
            if (customTarget && customTarget > 0) {
              if (currentTotal < customTarget) indicator = `Faltan ${customTarget - currentTotal} NL para Objetivo (${customTarget})`;
              else if (currentTotal === customTarget) indicator = `Objetivo Alcanzado (${customTarget})`;
              else if (currentTotal > customTarget && currentTotal < threshold.mrv) indicator = `Superó Objetivo (${customTarget}), cerca de MRV (${threshold.mrv})`;
              else indicator = `Límite MRV superado (${threshold.mrv})`;
            } else {
              indicator = evalDetailed.humanLabel;
            }

            const volSteps = buildVolumeReasoningSteps(evalDetailed);

            return (
              <ReasoningTooltip
                trigger={
                  <div style={{
                    fontSize: '12px', fontWeight: 600, color: badgeColor,
                    background: 'rgba(255,255,255,0.05)', padding: '2px 8px',
                    borderRadius: '12px', border: `1px solid ${badgeColor}40`,
                    display: 'flex', alignItems: 'center', gap: '4px',
                    cursor: 'pointer'
                  }}>
                    <span>Patrón: {threshold.label} ({currentTotal} NL)</span>
                    <span style={{ color: '#a4b0a8' }}>|</span>
                    <span>{indicator}</span>
                  </div>
                }
                title={`Volumen: ${threshold.label}`}
                steps={volSteps}
                source={evalDetailed.source}
                recommendation={evalDetailed.recommendation}
              />
            );
          } else {
            // Modo Hipertrofia (Original)
            if (!ex.grupo_muscular) return null;
            const gmRaw = ex.grupo_muscular;
            const gmNormalized = getThresholdsForMuscleGroup(gmRaw, periodizationConfig?.nivel_atleta, periodizationConfig?.objetivo as any).gm;
            const currentTotal = weeklyVolume[gmNormalized] || 0;
            const level = periodizationConfig?.nivel_atleta || 'intermedio';
            const thresholds = getThresholdsForMuscleGroup(gmRaw, level as any, periodizationConfig?.objetivo as any);
            const customTarget = weeklyTargets[gmNormalized];

            let indicator = '';
            let badgeColor = '';

            if (customTarget && customTarget > 0) {
              if (currentTotal < customTarget) {
                indicator = `Faltan ${customTarget - currentTotal} para Objetivo (${customTarget})`;
                badgeColor = '#fbbf24';
              } else if (currentTotal === customTarget) {
                indicator = `Objetivo Alcanzado (${customTarget})`;
                badgeColor = 'var(--color-success)';
              } else if (currentTotal > customTarget && currentTotal < thresholds.mrv) {
                indicator = `Superó Objetivo, cerca de MRV (${thresholds.mrv})`;
                badgeColor = 'var(--color-warning)';
              } else {
                indicator = `Límite MRV superado (${thresholds.mrv})`;
                badgeColor = 'var(--color-danger)';
              }
            } else {
              if (currentTotal < thresholds.mev) {
                indicator = `Faltan ${thresholds.mev - currentTotal} para MEV (${thresholds.mev})`;
                badgeColor = '#fbbf24';
              } else if (currentTotal >= thresholds.mev && currentTotal < thresholds.mavMin) {
                indicator = `Faltan ${thresholds.mavMin - currentTotal} para MAV (${thresholds.mavMin}-${thresholds.mavMax})`;
                badgeColor = '#34d399';
              } else if (currentTotal >= thresholds.mavMin && currentTotal <= thresholds.mavMax) {
                indicator = `Óptimo en MAV (${thresholds.mavMin}-${thresholds.mavMax})`;
                badgeColor = 'var(--color-success)';
              } else if (currentTotal > thresholds.mavMax && currentTotal < thresholds.mrv) {
                indicator = `Cerca de MRV (${thresholds.mrv})`;
                badgeColor = 'var(--color-warning)';
              } else {
                indicator = `¡Peligro! MRV (${thresholds.mrv}) superado.`;
                badgeColor = 'var(--color-danger)';
              }
            }

            return (
              <div style={{
                fontSize: '12px', fontWeight: 600, color: badgeColor,
                background: 'rgba(255,255,255,0.05)', padding: '2px 8px',
                borderRadius: '12px', border: `1px solid ${badgeColor}40`,
                display: 'flex', alignItems: 'center', gap: '4px'
              }}>
                <span>Llevas: {currentTotal} series</span>
                <span style={{ color: '#a4b0a8' }}>|</span>
                <span>{indicator}</span>
              </div>
            );
          }
        })()}
      </div>
    </>
  );
}
