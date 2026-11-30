import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useModalA11y } from '../../hooks/useModalA11y';
import { getBlockTypeLabel } from '../../lib/exerciseBlockUtils';
import type { ActiveExercise } from '../../lib/workoutDraft';
import { isExerciseFinished } from '../../lib/workoutProgress';
import { ExerciseBlockSequence } from '../common/ExerciseBlockSequence';
import './WorkoutSupersetDialog.css';

export interface WorkoutBlockDraft {
  blockId?: string;
  ids: string[];
  roundRest: number;
  transitionRest: number;
}

type AutomaticMode = 'supersets' | 'circuit' | 'reset';

interface Props {
  exercises: ActiveExercise[];
  currentId: string;
  onClose: () => void;
  onSave: (draft: WorkoutBlockDraft) => boolean;
  onUngroup: (blockId: string) => void;
  onSwap: (oldPartnerId: string, newPartnerId: string) => void;
  onAutomatic: (mode: AutomaticMode) => void;
}

function newDraft(members: ActiveExercise[] = []): WorkoutBlockDraft {
  return {
    blockId: members[0]?.block_id,
    ids: members.map(member => member.id),
    roundRest: members[0]?.block_rest ?? 90,
    transitionRest: members[0]?.transition_rest ?? 10,
  };
}

function groupedExercises(exercises: ActiveExercise[]): ActiveExercise[][] {
  const groups = new Map<string, ActiveExercise[]>();
  for (const exercise of exercises) {
    if (!exercise.block_id) continue;
    const group = groups.get(exercise.block_id) ?? [];
    group.push(exercise);
    groups.set(exercise.block_id, group);
  }
  return [...groups.values()].filter(members => members.length >= 2);
}

function blockLabel(members: ActiveExercise[]) {
  return 'Bloque ' + (members[0].block_tag?.slice(0, -1) || 'sin letra');
}

export default function WorkoutSupersetDialog({ exercises, currentId, onClose, onSave, onUngroup, onSwap, onAutomatic }: Props) {
  const groups = groupedExercises(exercises);
  const [draft, setDraft] = useState<WorkoutBlockDraft | null>(() => groups.length ? null : newDraft());
  const [status, setStatus] = useState('');
  const [automatic, setAutomatic] = useState<AutomaticMode | null>(null);
  const [partnerId, setPartnerId] = useState('');
  const [replacementId, setReplacementId] = useState('');
  const titleId = useId();
  const dialogRef = useModalA11y<HTMLDivElement>({ isOpen: true, onClose });
  const scrollRef = useRef<HTMLDivElement>(null);
  const sectionRef = useRef<HTMLHeadingElement>(null);
  const isEditing = draft !== null;

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, []);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    sectionRef.current?.focus({ preventScroll: true });
  }, [isEditing]);

  const candidates = exercises.filter(exercise => !isExerciseFinished(exercise)
    || Boolean(draft?.blockId && exercise.block_id === draft.blockId));
  const selected = candidates.filter(exercise => draft?.ids.includes(exercise.id));
  const movedFrom = groups.filter(group => group[0].block_id !== draft?.blockId
    && group.some(exercise => selected.includes(exercise)));
  const pendingCount = exercises.filter(exercise => !isExerciseFinished(exercise)).length;

  const edit = (members?: ActiveExercise[]) => {
    setStatus('');
    setDraft(newDraft(members));
  };

  const save = () => {
    if (!draft || selected.length < 2) return;
    if (!onSave({ ...draft, ids: selected.map(exercise => exercise.id) })) return;
    setDraft(null);
    setStatus('Bloque guardado.');
  };

  const activeGroup = groups.find(group => group.some(exercise => exercise.id === currentId));
  const partners = activeGroup?.filter(exercise => exercise.id !== currentId) ?? [];
  const replacements = exercises.filter(exercise => !activeGroup?.includes(exercise) && !isExerciseFinished(exercise));
  const selectedPartner = partners.some(exercise => exercise.id === partnerId) ? partnerId : partners[0]?.id;
  const selectedReplacement = replacements.find(exercise => exercise.id === replacementId);

  return createPortal(
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- backdrop click; the dialog handles Escape and focus.
    <div className="active-session-modal-overlay workout-block-overlay" onClick={event => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <div
        className="workout-block-dialog"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="workout-block-header">
          <h2 id={titleId}>Entrenar en Súper Serie</h2>
          <button type="button" className="workout-block-icon" aria-label="Cerrar configuración de superseries" onClick={onClose}>×</button>
        </div>
        <div ref={scrollRef} className="workout-block-scroll">
          {draft ? (
            <>
              <h3 ref={sectionRef} tabIndex={-1}>{draft.blockId ? 'Editar bloque' : 'Nuevo bloque'}</h3>
              <p className="workout-block-muted">Marca los ejercicios que quieres alternar. Se encadenarán en el orden de la lista.</p>
              <fieldset className="workout-block-options">
                <legend>Ejercicios del bloque</legend>
                {candidates.map(exercise => (
                  <label key={exercise.id} className="workout-block-option">
                    <span className="workout-block-control">
                      <input
                        type="checkbox"
                        aria-label={exercise.nombre}
                        checked={draft.ids.includes(exercise.id)}
                        onChange={event => {
                          const checked = event.currentTarget.checked;
                          setDraft(previous => previous && {
                            ...previous,
                            ids: checked ? [...previous.ids, exercise.id] : previous.ids.filter(id => id !== exercise.id),
                          });
                        }}
                      />
                      <span aria-hidden="true" className="workout-block-check"><span>✓</span></span>
                    </span>
                    <span className="workout-block-option-text">
                      <strong>{exercise.nombre}</strong>
                      <span className="workout-block-muted">
                        {[exercise.grupo, exercise.id === currentId && 'Actual', exercise.block_tag].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  </label>
                ))}
                {candidates.length < 2 && <p className="workout-block-muted">Se necesitan dos ejercicios disponibles para formar un bloque.</p>}
              </fieldset>
              <ExerciseBlockSequence members={selected} status="Orden que se aplicará" />
              {movedFrom.length > 0 && (
                <p className="workout-block-notice">
                  Se moverán los ejercicios marcados de {movedFrom.map(blockLabel).join(', ')}. Si queda un solo ejercicio en un bloque, pasará a series individuales.
                </p>
              )}
              <div className="workout-block-rests">
                <label>
                  <span>Transición (s)</span>
                  <input type="number" inputMode="numeric" min={0} max={120} value={draft.transitionRest} onChange={event => {
                    const seconds = Math.min(120, Math.max(0, Number.parseInt(event.currentTarget.value, 10) || 0));
                    setDraft(previous => previous && { ...previous, transitionRest: seconds });
                  }} />
                </label>
                <label>
                  <span>Descanso de ronda (s)</span>
                  <input type="number" inputMode="numeric" min={0} max={300} value={draft.roundRest} onChange={event => {
                    const seconds = Math.min(300, Math.max(0, Number.parseInt(event.currentTarget.value, 10) || 0));
                    setDraft(previous => previous && { ...previous, roundRest: seconds });
                  }} />
                </label>
              </div>
            </>
          ) : (
            <>
              <h3 ref={sectionRef} tabIndex={-1}>Bloques de esta sesión</h3>
              {status && <p role="status" className="workout-block-status">{status}</p>}
              {groups.length === 0 && <p className="workout-block-muted">Todavía no hay ejercicios encadenados.</p>}
              {groups.map(members => (
                <section key={members[0].block_id} className="workout-block-summary" aria-label={blockLabel(members)}>
                  <h4>{blockLabel(members)} · {getBlockTypeLabel(members.length)}</h4>
                  <ol aria-label="Ejercicios encadenados">
                    {members.map(exercise => <li key={exercise.id}>{exercise.nombre}</li>)}
                  </ol>
                  <p className="workout-block-muted">{members[0].transition_rest ?? 10} s de transición · {members[0].block_rest ?? 90} s entre rondas</p>
                  <div className="workout-block-actions">
                    <button type="button" className="workout-block-button" onClick={() => edit(members)}>Editar</button>
                    <button type="button" className="workout-block-button workout-block-danger" onClick={() => {
                      onUngroup(members[0].block_id!);
                      setStatus('Bloque desvinculado.');
                    }}>Desvincular</button>
                  </div>
                </section>
              ))}
              {partners.length > 0 && replacements.length > 0 && (
                <details className="workout-block-detail">
                  <summary>Cambiar compañero por máquina ocupada</summary>
                  <div className="workout-block-swap">
                    <label>Ejercicio que sale
                      <select value={selectedPartner} onChange={event => setPartnerId(event.currentTarget.value)}>
                        {partners.map(exercise => <option key={exercise.id} value={exercise.id}>{exercise.nombre}</option>)}
                      </select>
                    </label>
                    <label>Ejercicio que entra
                      <select value={selectedReplacement?.id ?? ''} onChange={event => setReplacementId(event.currentTarget.value)}>
                        <option value="">Seleccionar ejercicio</option>
                        {replacements.map(exercise => <option key={exercise.id} value={exercise.id}>
                          {exercise.nombre}{exercise.block_tag ? ' · ' + exercise.block_tag : ''}
                        </option>)}
                      </select>
                    </label>
                    <button type="button" className="workout-block-button" disabled={!selectedPartner || !selectedReplacement} onClick={() => {
                      if (!selectedPartner || !selectedReplacement) return;
                      onSwap(selectedPartner, selectedReplacement.id);
                      setPartnerId('');
                      setReplacementId('');
                      setStatus('Compañero actualizado.');
                    }}>Cambiar compañero</button>
                  </div>
                </details>
              )}
              {exercises.length >= 2 && (
                <details className="workout-block-detail" onToggle={event => { if (!event.currentTarget.open) setAutomatic(null); }}>
                  <summary>Acciones para toda la sesión</summary>
                  <div className="workout-block-actions">
                    <button type="button" className="workout-block-button" onClick={() => setAutomatic('supersets')}>Agrupar en parejas</button>
                    <button type="button" className="workout-block-button" onClick={() => setAutomatic('circuit')}>Crear circuito completo</button>
                    {groups.length > 0 && <button type="button" className="workout-block-button workout-block-danger" onClick={() => setAutomatic('reset')}>Desvincular todos</button>}
                  </div>
                  {automatic && (
                    <>
                      <p className="workout-block-notice">
                        {automatic === 'reset' ? 'Se desvincularán todos los ejercicios de esta sesión.'
                          : automatic === 'supersets' ? 'Se reemplazarán los bloques actuales por parejas en toda la sesión.'
                            : 'Se reemplazarán los bloques actuales por un solo circuito en toda la sesión.'}
                      </p>
                      <button type="button" className="workout-block-button" onClick={() => {
                        onAutomatic(automatic);
                        setStatus('Bloques actualizados.');
                        setAutomatic(null);
                      }}>Confirmar para toda la sesión</button>
                    </>
                  )}
                </details>
              )}
            </>
          )}
        </div>
        <footer className="workout-block-footer">
          {draft ? (
            <>
              <button type="button" className="workout-block-button" onClick={() => setDraft(null)}>Cancelar</button>
              <button type="button" className="workout-block-button workout-block-primary" onClick={save} disabled={selected.length < 2}>
                {selected.length < 2 ? 'Selecciona al menos 2' : draft.blockId ? 'Guardar bloque' : 'Encadenar ' + selected.length + ' ejercicios'}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="workout-block-button" onClick={onClose}>Listo</button>
              <button type="button" className="workout-block-button workout-block-primary" onClick={() => edit()} disabled={pendingCount < 2}>Nuevo bloque</button>
            </>
          )}
        </footer>
      </div>
    </div>,
    document.body,
  );
}
