import { useEffect, useRef, useState, type FormEvent } from 'react';
import { FOOD_REPORT_TYPES, reportCatalogFood, type FoodReportType } from '../../lib/foodCatalogReports';
import type { FoodItem } from '../../types/nutrition.types';

export function FoodCatalogReportForm({ food, onBack, onSent }: {
  food: FoodItem;
  onBack: () => void;
  onSent: (message: string) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const sending = useRef(false);
  const [type, setType] = useState<FoodReportType>('macros');
  const [details, setDetails] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'error'>('idle');

  useEffect(() => {
    heading.current?.focus();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setStatus('sending');
    try {
      const result = await reportCatalogFood(food, type, details);
      onSent(result === 'duplicate' ? 'Ya enviaste un reporte de este tipo para esta ficha.' : 'Reporte enviado para revisión.');
    } catch {
      setStatus('error');
    } finally {
      sending.current = false;
    }
  }

  return (
    <form className="food-selector-custom-form food-catalog-report-form" onSubmit={submit}>
      <h3 ref={heading} tabIndex={-1}>Reportar un error</h3>
      <p>{food.nombre}</p>
      <label>
        ¿Qué dato está mal?
        <select value={type} onChange={event => setType(event.target.value as FoodReportType)}>
          {Object.entries(FOOD_REPORT_TYPES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label>
        Detalles (opcional)
        <textarea rows={4} maxLength={800} value={details} onChange={event => setDetails(event.target.value)}
          placeholder="Ej. La etiqueta indica 2 tajadas (30 g)." />
      </label>
      {status === 'error' && <p className="food-selector-form-error" role="alert">No se pudo enviar el reporte. Revisa tu conexión e inténtalo de nuevo.</p>}
      <div className="food-selector-market-actions">
        <button type="button" className="btn btn-ghost" onClick={onBack} disabled={status === 'sending'}>Volver</button>
        <button type="submit" className="btn btn-primary" disabled={status === 'sending'}>
          {status === 'sending' ? 'Enviando…' : 'Enviar reporte'}
        </button>
      </div>
    </form>
  );
}
