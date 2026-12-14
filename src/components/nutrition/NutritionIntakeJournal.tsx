import { useId, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { useModalA11y } from '../../hooks/useModalA11y';
import {
  formatIntakeDate, formatIntakeNumber, formatIntakeServing, intakeDateKey, isIntakeSubstitution, scaleIntake, totalIntake,
  type IntakeData, type IntakeRecord, type IntakeTarget,
} from '../../lib/nutritionIntake';
import type { NutritionTotals } from '../../types/nutrition.types';
import './NutritionIntake.css';

export function IntakeMacros({ totals }: { totals: NutritionTotals }) {
  return <span>{formatIntakeNumber(totals.calorias)} kcal · P {formatIntakeNumber(totals.proteina)} g · C {formatIntakeNumber(totals.carbohidratos)} g · G {formatIntakeNumber(totals.grasa)} g</span>;
}

export function IntakeDateInput({ date, onChange, label = 'Fecha de consumo' }: {
  date: string; onChange: (date: string) => void; label?: string;
}) {
  return <label className="nutrition-intake-date">{label}
    <input type="date" value={date} max={intakeDateKey()} min="2000-01-01"
      onChange={event => { if (event.currentTarget.validity.valid && event.target.value) onChange(event.target.value); }} />
  </label>;
}

export function NutritionIntakeEntries({ records, onEdit }: { records: (IntakeRecord & { pending?: boolean })[];
  onEdit?: (record: IntakeRecord, data: IntakeData) => void }) {
  const consumed = records.filter(row => row.datos !== null);
  if (!consumed.length) return <p>Sin consumo registrado.</p>;
  return (
    <>
      <p className="nutrition-intake-totals"><IntakeMacros totals={totalIntake(consumed)} /></p>
      <ul className="nutrition-intake-entries">
        {consumed.map(row => {
          const data = row.datos!;
          const { comida, planeado, consumido, referencia } = data;
          const differs = planeado.nombre !== consumido.nombre || planeado.cantidad !== consumido.cantidad || planeado.unidad !== consumido.unidad;
          return <li key={row.clave}>
            <div>
              <strong>{consumido.nombre}</strong>
              <span>{comida} · {formatIntakeServing(consumido)}</span>
              {differs && <span>Planeado · {formatIntakeServing(planeado)} · {planeado.nombre}</span>}
              {isIntakeSubstitution(data) && <span>Sustitución · {referencia.nombre}</span>}
              {consumido.cantidad === 0 && <span>Consumo cero</span>}
              <IntakeMacros totals={consumido} />
              {row.pending && <span>Pendiente de sincronizar</span>}
            </div>
            {onEdit && <button type="button" className="btn btn-ghost"
              aria-label={`Editar consumo de ${consumido.nombre}`} onClick={() => onEdit(row, data)}>Editar</button>}
          </li>;
        })}
      </ul>
    </>
  );
}

export function NutritionIntakeEditor({ target, onSave, onClose }: {
  target: IntakeTarget;
  onSave: (data: IntakeData | null) => Promise<void>;
  onClose: () => void;
}) {
  const { datos } = target;
  const titleId = useId();
  const [quantity, setQuantity] = useState(String(datos.consumido.cantidad));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const rawAmount = quantity.trim().replace(',', '.');
  const amount = /^\d+(?:\.\d*)?$|^\.\d+$/.test(rawAmount) ? Number(rawAmount) : NaN;
  const scaled = amount === 0 || (amount >= 0.01 && amount <= 100000) ? scaleIntake(datos.referencia, amount) : null;
  const dialogRef = useModalA11y<HTMLFormElement>({ isOpen: true, onClose: () => { if (!saving) onClose(); }, preventScroll: true });

  const submit = async (data: IntakeData | null) => {
    setSaving(true);
    setError(false);
    try {
      await onSave(data);
      onClose();
    } catch {
      setError(true);
      setSaving(false);
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!saving && scaled) void submit({ ...datos, consumido: scaled });
  };

  return createPortal(
    <div className="modal-overlay modal-overlay-enter open nutrition-intake-overlay">
      <form className="modal-box modal-enter nutrition-intake-modal" ref={dialogRef} role="dialog" aria-modal="true"
        aria-labelledby={titleId} onSubmit={onSubmit}>
        <h3 id={titleId}>{target.registrado ? 'Editar consumo' : 'Registrar consumo'}</h3>
        <p>{formatIntakeDate(target.fecha)} · {datos.comida}</p>
        <p><strong>{datos.referencia.nombre}</strong></p>
        {isIntakeSubstitution(datos) && <p>En el plan · {datos.planeado.nombre}</p>}
        <label className="nutrition-intake-date">Cantidad consumida ({datos.referencia.unidad})
          <input type="text" inputMode="decimal" value={quantity} onChange={event => setQuantity(event.target.value)} required />
        </label>
        <button type="button" className="btn btn-ghost nutrition-intake-zero" disabled={saving || amount === 0}
          onClick={() => setQuantity('0')}>No consumí este alimento</button>
        {scaled && <p><IntakeMacros totals={scaled} /></p>}
        {error && <p role="alert">No se pudo guardar el consumo en este dispositivo. Inténtalo otra vez.</p>}
        <div className="nutrition-intake-actions">
          <button type="submit" className="btn btn-primary" disabled={!scaled || saving}>Guardar consumo</button>
          <button type="button" className="btn btn-ghost" disabled={saving} onClick={onClose}>Cancelar</button>
          {target.registrado && <button type="button" className="btn btn-ghost" disabled={saving}
            onClick={() => void submit(null)}>Quitar registro</button>}
        </div>
      </form>
    </div>, document.body);
}
