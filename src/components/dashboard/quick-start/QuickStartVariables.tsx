import { useState, type Dispatch, type SetStateAction } from 'react';
import { useConfirm } from '../../../context/ConfirmDialogContext';
import { canonicalPlanVariableKey } from '../../../lib/planEditing';
import type { GlobalVariable } from '../../../types/database.types';
import { variableKey, type ShowToast } from './quickStartPlan';
import { styles } from './quickStartStyles';

interface Props {
  globalVars: GlobalVariable[];
  setGlobalVars: Dispatch<SetStateAction<GlobalVariable[]>>;
  varDefinitions: Record<string, string>;
  setVarDefinitions: Dispatch<SetStateAction<Record<string, string>>>;
  onRemoveVariable: (variable: GlobalVariable) => void;
  showToast: ShowToast;
}

export function QuickStartVariables({
  globalVars, setGlobalVars, varDefinitions, setVarDefinitions, onRemoveVariable, showToast,
}: Props) {
  const confirm = useConfirm();
  const [newVarName, setNewVarName] = useState('');
  const [newVarDefault, setNewVarDefault] = useState('');
  const [newVarDef, setNewVarDef] = useState('');

  const handleAddVariable = () => {
    const cleanName = newVarName.trim();
    if (!cleanName) {
      showToast('Por favor, ingresa el nombre de la variable.', 'error');
      return;
    }

    const varId = cleanName.toLowerCase().trim();
    if (globalVars.some(v => variableKey(v) === canonicalPlanVariableKey(varId) || v.label.toLowerCase().trim() === varId)) {
      showToast('Esta variable ya existe en tu plan.', 'error');
      return;
    }

    const newVar: GlobalVariable = {
      id: varId,
      label: cleanName.toUpperCase(),
      type: 'text',
      defaultValue: newVarDefault.trim() || 'A definir',
    };

    setGlobalVars((prev) => [...prev, newVar]);
    if (newVarDef.trim()) {
      setVarDefinitions((prev) => ({
        ...prev,
        [varId]: newVarDef.trim()
      }));
    }
    setNewVarName('');
    setNewVarDefault('');
    setNewVarDef('');
    showToast(`✅ Variable "${cleanName.toUpperCase()}" agregada`, 'success');
  };

  const handleRemoveVariable = async (varId: string) => {
    const variable = globalVars.find((v) => v.id === varId);
    if (!variable) return;

    if (!(await confirm(
      `¿Seguro que deseas eliminar la variable "${variable.label}" del plan? Se eliminará de todos los ejercicios.`,
      { title: 'Eliminar variable', confirmText: 'Eliminar', danger: true }
    ))) {
      return;
    }

    setGlobalVars((prev) => prev.filter((v) => v.id !== varId));
    onRemoveVariable(variable);
    setVarDefinitions((prev) => {
      const copy = { ...prev };
      delete copy[varId];
      return copy;
    });
    showToast(`❌ Variable "${variable.label}" eliminada`, 'info');
  };

  const updateGlobalVar = (varId: string, value: string) => {
    setGlobalVars((prev) => prev.map((v) => (v.id === varId ? { ...v, defaultValue: value } : v)));
  };

  return (
    <div style={styles.card}>
      <div style={styles.sectionLabel}>
        <span style={styles.stepBadge}>3</span>
        Variables del Plan
      </div>
      <p style={{ fontSize: '12px', color: '#a4b0a8', margin: '0 0 14px 0', lineHeight: '1.4' }}>
        Define qué variables quieres medir en tus ejercicios. Los valores por defecto se usarán como plantilla para cada ejercicio nuevo, y puedes eliminarlos o añadir campos personalizados (ej: Tempo, Notas).
      </p>

      {/* Form to add a new variable */}
      <div style={{
        display: 'flex',
        gap: '8px',
        marginBottom: '16px',
        background: 'rgba(255,255,255,0.02)',
        padding: '12px',
        borderRadius: '10px',
        border: '1px solid rgba(255,255,255,0.04)',
        alignItems: 'flex-end',
        flexWrap: 'wrap'
      }}>
        <div style={{ flex: 1, minWidth: '130px' }}>
          <label style={{ ...styles.label, marginBottom: '4px' }}>Nueva Variable</label>
          <input
            type="text"
            placeholder="Ej: RPE, Tempo, Cadencia..."
            value={newVarName}
            onChange={(e) => setNewVarName(e.target.value)}
            style={{ ...styles.input, height: '38px', fontSize: '12px' }}
          />
        </div>
        <div style={{ flex: 1, minWidth: '100px' }}>
          <label style={{ ...styles.label, marginBottom: '4px' }}>Valor por defecto</label>
          <input
            type="text"
            placeholder="Ej: 3010, 8..."
            value={newVarDefault}
            onChange={(e) => setNewVarDefault(e.target.value)}
            style={{ ...styles.input, height: '38px', fontSize: '12px' }}
          />
        </div>
        <div style={{ flex: 2, minWidth: '200px' }}>
          <label style={{ ...styles.label, marginBottom: '4px' }}>Explicación teórica (opcional)</label>
          <input
            type="text"
            placeholder="Ej: Mide la velocidad de ejecución..."
            value={newVarDef}
            onChange={(e) => setNewVarDef(e.target.value)}
            style={{ ...styles.input, height: '38px', fontSize: '12px' }}
          />
        </div>
        <button
          type="button"
          onClick={handleAddVariable}
          style={{
            height: '38px',
            padding: '0 16px',
            borderRadius: '10px',
            background: 'var(--theme-badge-bg)',
            border: '1px solid var(--theme-border)',
            color: 'var(--theme-primary)',
            fontSize: '12px',
            fontWeight: 700,
            fontFamily: "'Inter', sans-serif",
            cursor: 'pointer',
            transition: 'all 0.3s ease',
          }}
        >
          + Añadir
        </button>
      </div>

      {/* List of active variables */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {globalVars.map((gv) => (
          <div key={gv.id} style={{
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            background: 'rgba(255,255,255,0.01)',
            border: '1px solid rgba(255,255,255,0.03)',
            padding: '10px 12px',
            borderRadius: '10px',
            flexWrap: 'wrap'
          }}>
            <span style={{
              fontSize: '12px',
              color: 'white',
              fontWeight: 600,
              flex: 1,
              fontFamily: "'Inter', sans-serif",
              minWidth: '130px'
            }}>
              {gv.label}
            </span>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '12px', color: '#a4b0a8', fontWeight: 600 }}>DEF:</span>
              <input
                type="text"
                value={gv.defaultValue}
                onChange={(e) => updateGlobalVar(gv.id, e.target.value)}
                placeholder="A definir"
                style={{
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid var(--theme-border)',
                  borderRadius: '8px',
                  color: 'white',
                  padding: '6px 10px',
                  fontSize: '12px',
                  width: '80px',
                  height: '30px',
                  outline: 'none',
                  boxSizing: 'border-box'
                }}
              />

              <span style={{ fontSize: '12px', color: '#a4b0a8', fontWeight: 600, marginLeft: '6px' }}>GUÍA:</span>
              <input
                type="text"
                value={varDefinitions[gv.id] ?? ''}
                onChange={(e) => {
                  const val = e.target.value;
                  setVarDefinitions(prev => ({
                    ...prev,
                    [gv.id]: val
                  }));
                }}
                placeholder="Explicación teórica..."
                style={{
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid var(--theme-border)',
                  borderRadius: '8px',
                  color: 'white',
                  padding: '6px 10px',
                  fontSize: '12px',
                  width: '180px',
                  height: '30px',
                  outline: 'none',
                  boxSizing: 'border-box'
                }}
              />

              <button
                type="button"
                onClick={() => handleRemoveVariable(gv.id)}
                style={{
                  background: 'rgba(239, 68, 68, 0.08)',
                  border: '1px solid rgba(239, 68, 68, 0.2)',
                  borderRadius: '6px',
                  color: '#fca5a5',
                  width: '28px',
                  height: '28px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '14px',
                  transition: 'all 0.2s',
                  padding: 0
                }}
                title="Eliminar variable"
              >
                &times;
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>

  );
}
