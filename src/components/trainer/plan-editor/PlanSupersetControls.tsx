import { ExerciseBlockSequence } from '../../common/ExerciseBlockSequence';
import { getBlockTypeLabel } from '../../../lib/exerciseBlockUtils';
import type { Exercise } from '../../../types/database.types';

export type BlockRestSettings = Partial<Pick<Exercise, 'block_rest' | 'transition_rest'>>;

interface HeaderProps {
  members: Exercise[];
  blockTags: Record<string, string>;
  offset: boolean;
  onAdjustRest: (updates: BlockRestSettings) => void;
  onUngroup: () => void;
}

export function PlanSupersetHeader({ members, blockTags, offset, onAdjustRest, onUngroup }: HeaderProps) {
  return (
    <div style={{
      background: 'linear-gradient(90deg, rgba(145, 182, 161, 0.15), rgba(167, 139, 250, 0.1))',
      border: '1px solid rgba(145, 182, 161, 0.4)',
      borderBottom: 'none',
      borderRadius: '14px 14px 0 0',
      padding: '10px 14px',
      marginBottom: '-4px',
      marginTop: offset ? '12px' : '0',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: '10px',
      zIndex: 2,
      position: 'relative'
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <span style={{ fontSize: '12px', color: '#67e8f9', fontWeight: 800, fontFamily: "'Inter', sans-serif" }}>
          ⚡ BLOQUE {blockTags[members[0].id].charAt(0)} — {getBlockTypeLabel(members.length).toUpperCase()} ({members.length} ejercicios)
        </span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
        <label style={{ fontSize: '12px', color: 'rgba(255,255,255,0.75)', display: 'flex', alignItems: 'center', gap: '6px' }}>
          ⏱️ Descanso ronda:
          <input
            type="number"
            value={members[0].block_rest ?? 90}
            onChange={(e) => onAdjustRest({ block_rest: parseInt(e.target.value, 10) || 0 })}
            style={{ width: '55px', padding: '3px 6px', background: 'rgba(0,0,0,0.6)', border: '1px solid rgba(145, 182, 161,0.4)', borderRadius: '6px', color: '#67e8f9', fontWeight: 700, textAlign: 'center' }}
          />
          s
        </label>
        <label style={{ fontSize: '12px', color: 'rgba(255,255,255,0.75)', display: 'flex', alignItems: 'center', gap: '6px' }}>
          ⚡ Transición:
          <input
            type="number"
            value={members[0].transition_rest ?? 10}
            onChange={(e) => onAdjustRest({ transition_rest: parseInt(e.target.value, 10) || 0 })}
            style={{ width: '45px', padding: '3px 6px', background: 'rgba(0,0,0,0.6)', border: '1px solid rgba(196,181,253,0.4)', borderRadius: '6px', color: '#c4b5fd', fontWeight: 700, textAlign: 'center' }}
          />
          s
        </label>
        <button
          type="button"
          onClick={onUngroup}
          style={{ background: 'rgba(239, 68, 68, 0.15)', border: '1px solid rgba(239, 68, 68, 0.35)', color: '#f87171', padding: '4px 10px', borderRadius: '6px', fontSize: '12px', fontWeight: 700, cursor: 'pointer', fontFamily: "'Inter', sans-serif" }}
        >
          ✕ Desagrupar
        </button>
      </div>
      <ExerciseBlockSequence members={members.map(member => ({ ...member, tag: blockTags[member.id] }))} />
    </div>
  );
}

interface PickerProps {
  ex: Exercise;
  exercises: Exercise[];
  blockTags: Record<string, string>;
  open: boolean;
  onToggle: () => void;
  onLink: (targetId: string) => void;
  onUngroup: () => void;
}

export function PlanSupersetPicker({ ex, exercises, blockTags, open, onToggle, onLink, onUngroup }: PickerProps) {
  const tag = blockTags[ex.id];
  const isBlocked = Boolean(ex.block_id && tag);
  return (
    <div style={{ position: 'relative' }}>
      <button
        type="button"
        onClick={onToggle}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: '5px',
          padding: '6px 12px', borderRadius: '8px',
          background: isBlocked ? 'rgba(145, 182, 161, 0.15)' : 'rgba(255,255,255,0.04)',
          border: `1px solid ${isBlocked ? 'rgba(145, 182, 161, 0.4)' : 'rgba(255,255,255,0.08)'}`,
          color: isBlocked ? '#67e8f9' : '#a4b0a8',
          fontSize: '12px', fontWeight: 700, fontFamily: "'Inter', sans-serif",
          cursor: 'pointer', transition: 'all 0.2s', textTransform: 'none', letterSpacing: '0'
        }}
        title="Agrupar en Súper Serie o Circuito"
        aria-expanded={open}
      >
        🔗 {isBlocked ? `En Súper Serie (${tag})` : 'Súper Serie / Circuito'}
      </button>

      {open && (
        <div className="planner-block-picker">
          <div style={{ fontSize: '12px', color: '#a4b0a8', fontWeight: 700, fontFamily: "'Inter', sans-serif", padding: '4px 8px', textTransform: 'none', letterSpacing: '0' }}>
            VINCULAR EN SÚPER SERIE CON OTRO EJERCICIO
          </div>
          {exercises.map(other => {
            const otherTag = blockTags[other.id];
            const isOtherBlocked = !!(other.block_id && otherTag);
            const isSameBlock = !!(ex.block_id && other.block_id && ex.block_id === other.block_id);
            if (other.id === ex.id || isSameBlock) return null;

            return (
              <button
                key={other.id}
                type="button"
                onClick={() => onLink(other.id)}
                style={{
                  display: 'block', width: '100%', textAlign: 'left',
                  padding: '8px 10px', borderRadius: '8px',
                  background: 'transparent', border: 'none',
                  color: 'rgba(255,255,255,0.85)', cursor: 'pointer',
                  fontSize: '12px', transition: 'background 0.15s'
                }}
                onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.06)')}
                onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                  <span style={{ fontWeight: 600, color: 'white' }}>
                    {other.nombre || 'Ejercicio sin nombre'}
                  </span>
                  {isOtherBlocked && (
                    <span style={{ fontSize: '12px', color: '#91b6a1', background: 'rgba(145, 182, 161,0.15)', padding: '1px 6px', borderRadius: '4px', fontWeight: 700 }}>
                      ⚡ {otherTag}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: '9.5px', color: '#a4b0a8', marginTop: '2px' }}>
                  {other.grupo_muscular ? `${other.grupo_muscular} · ` : ''}
                  {isOtherBlocked ? 'Se fusionará este bloque' : 'Se moverá junto a este ejercicio'}
                </div>
              </button>
            );
          })}
          {isBlocked && (
            <button
              type="button"
              onClick={onUngroup}
              style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 10px', borderRadius: '8px', background: 'rgba(239,68,68,0.1)', border: 'none', color: '#f87171', cursor: 'pointer', fontSize: '12px', marginTop: '6px', borderTop: '1px solid rgba(255,255,255,0.06)' }}
            >
              ✕ Desvincular de este bloque
            </button>
          )}
        </div>
      )}
    </div>
  );
}
