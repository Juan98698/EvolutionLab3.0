import { useState } from 'react';
import type { VolumeProposal } from '../../types/database.types';
import { reviewVolumeProposal, WORK_SETS } from '../../lib/volumeReview';

type Decision = Parameters<typeof reviewVolumeProposal>[2];

function ProposalCard({ proposal, onReview }: {
  proposal: VolumeProposal;
  onReview: (id: string, decision: Decision) => void;
}) {
  const [draft, setDraft] = useState<string[] | null>(null);
  return (
    <article className="card" style={{ minWidth: 0, padding: '1rem', overflowWrap: 'anywhere' }}>
      <h3 style={{ marginTop: 0 }}>{proposal.kind === 'deload' ? 'Descarga propuesta' : 'Cambio de series propuesto'}</h3>
      {proposal.week && <p>Semana {proposal.week}</p>}
      <p>{proposal.reason}</p>
      <ul style={{ paddingInlineStart: '1.25rem' }}>
        {proposal.changes.map((change, index) => {
          const { [WORK_SETS]: sets, rir, peso, repeticiones, descanso } = change.variables;
          return (
            <li key={`${change.dayIndex}:${change.exerciseIndex}`} style={{ marginBlock: '.5rem' }}>
              <strong>{change.exerciseName}</strong>
              {change.dayName && <span> · {change.dayName}</span>}
              <div>{change.fromSets} → {sets ?? change.fromSets} series de trabajo</div>
              <div style={{ color: 'var(--theme-muted)' }}>
                {[rir && `RIR ${rir}`, peso && `Carga ${peso.replace(/^🤖\s*/, '')}`,
                  repeticiones && `${repeticiones} repeticiones`, descanso && `Descanso ${descanso.replace(/^🤖\s*/, '')}`]
                  .filter(Boolean).join(' · ')}
              </div>
              {draft && (
                <label style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '.5rem', marginBlock: '.5rem' }}>
                  Series para {change.exerciseName}
                  <input
                    type="number" min="1" max="99" step="1" inputMode="numeric" style={{ width: '5rem' }}
                    value={draft[index]} onChange={event => {
                      const value = event.target.value;
                      setDraft(values => values?.map((previous, i) => i === index ? value : previous) ?? null);
                    }}
                  />
                </label>
              )}
            </li>
          );
        })}
      </ul>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '.5rem' }}>
        {draft ? (
          <>
            <button type="button" className="btn btn-primary" onClick={() => onReview(proposal.id, {
              type: 'edit', sets: draft.map(Number),
            })}>Aplicar edición</button>
            <button type="button" className="btn btn-ghost" onClick={() => setDraft(null)}>Cancelar edición</button>
          </>
        ) : (
          <>
            <button type="button" className="btn btn-primary" onClick={() => onReview(proposal.id, { type: 'approve' })}>Aprobar</button>
            <button type="button" className="btn btn-ghost" onClick={() => setDraft(
              proposal.changes.map(change => change.variables[WORK_SETS] ?? change.fromSets),
            )}>Editar series</button>
            <button type="button" className="btn btn-ghost" onClick={() => onReview(proposal.id, { type: 'keep' })}>Mantener</button>
          </>
        )}
      </div>
    </article>
  );
}

export function VolumeReviewPanel({ proposals, onReview }: {
  proposals: VolumeProposal[];
  onReview: (id: string, decision: Decision) => void;
}) {
  if (!proposals.length) return null;
  return (
    <section aria-labelledby="volume-review-title" style={{ display: 'grid', gap: '.75rem', marginBlock: '1rem' }}>
      <h2 id="volume-review-title" style={{ margin: 0 }}>Revisión de volumen</h2>
      <p style={{ margin: 0 }}>Las decisiones se aplican al atleta cuando guardes el plan.</p>
      {proposals.map(proposal => <ProposalCard key={proposal.id} proposal={proposal} onReview={onReview} />)}
    </section>
  );
}
