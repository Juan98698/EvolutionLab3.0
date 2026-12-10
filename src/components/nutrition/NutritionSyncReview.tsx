import { useState } from 'react';
import type { NutritionChoices, NutritionConflict } from '../../lib/nutritionPlanSync';

function describe(value: unknown): string {
  if (value === undefined || value === null || value === '') return 'Sin valor';
  if (typeof value === 'boolean') return value ? 'Sí' : 'No';
  if (typeof value !== 'object') return String(value);
  if (Array.isArray(value)) return value.map(describe).join(', ') || 'Sin elementos';
  const item = value as Record<string, unknown>;
  const name = typeof item.nombre === 'string' ? item.nombre : '';
  if (typeof item.cantidad === 'number') return `${name} · ${item.cantidad} ${item.unidad}`;
  if (Array.isArray(item.foods)) return [name, item.horario, describe(item.foods)].filter(Boolean).join(' · ');
  if (item.datos_plan && typeof item.datos_plan === 'object') {
    const plan = item.datos_plan as { days?: Record<string, { meals?: unknown[] }> };
    return [name, item.recomendaciones, ...Object.entries(plan.days || {}).map(([day, menu]) =>
      `${day}: ${describe(menu.meals)}`)].filter(Boolean).join(' · ');
  }
  return name || Object.values(item).map(describe).join(' · ');
}

export function NutritionSyncReview({ id, conflicts, onResolve }: {
  id: string;
  conflicts: NutritionConflict[];
  onResolve: (choices: NutritionChoices) => void;
}) {
  const [choices, setChoices] = useState<NutritionChoices>({});
  return <section id={id} className="nutrition-sync-review" tabIndex={-1} aria-label="Revisar cambios de la dieta">
    <h3>Esta dieta cambió en otro dispositivo</h3>
    <p>Elige qué conservar en cada diferencia. Los demás cambios se combinarán.</p>
    {conflicts.map(conflict => (
      <fieldset key={conflict.key}>
        <legend>{conflict.label}</legend>
        <label><input type="radio" name={id + conflict.key} checked={choices[conflict.key] === 'local'}
          onChange={() => setChoices(current => ({ ...current, [conflict.key]: 'local' }))} />
          <span><strong>En este dispositivo</strong><span>{describe(conflict.local)}</span></span>
        </label>
        <label><input type="radio" name={id + conflict.key} checked={choices[conflict.key] === 'remote'}
          onChange={() => setChoices(current => ({ ...current, [conflict.key]: 'remote' }))} />
          <span><strong>En la nube</strong><span>{describe(conflict.remote)}</span></span>
        </label>
      </fieldset>
    ))}
    <button className="btn btn-primary" type="button" disabled={conflicts.some(conflict => !choices[conflict.key])}
      onClick={() => onResolve(choices)}>Confirmar y sincronizar</button>
  </section>;
}
