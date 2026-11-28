import { getBlockTypeLabel } from '../../lib/exerciseBlockUtils';

interface BlockMember {
  id: string;
  nombre: string;
  tag?: string;
  progress?: string;
}

export function ExerciseBlockSequence({ members, currentId, next, status }: {
  members: BlockMember[];
  currentId?: string;
  next?: string;
  status?: string;
}) {
  if (members.length < 2) return null;

  return <div className="studio-block-sequence">
    <p className="studio-block-title">{getBlockTypeLabel(members.length)}{status && <span> · {status}</span>}</p>
    <ol aria-label="Orden de ejercicios del bloque">
      {members.map(member => (
        <li key={member.id} aria-current={member.id === currentId ? 'step' : undefined}>
          {member.tag && <span className="studio-block-tag">{member.tag}</span>}
          <span>{member.nombre || 'Ejercicio sin nombre'}</span>
          {member.id === currentId && <span className="studio-block-meta">Actual</span>}
          {member.progress && <span className="studio-block-meta">{member.progress}</span>}
        </li>
      ))}
    </ol>
    {next && <p className="studio-block-next">Siguiente: {next}</p>}
  </div>;
}
