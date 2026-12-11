import { useEffect, useState, type FormEvent } from 'react';
import { FOOD_CATEGORIES } from '../../types/nutrition.types';
import {
  CORRECTION_UNITS, editCatalogFood, foodCorrectionKey, getFoodCatalogCorrection, saveFoodCatalogCorrection,
  type FoodCatalogCorrection, type FoodCorrectionValues,
} from '../../lib/foodCatalogCorrections';
import type { FoodSnapshot } from '../../lib/foodCatalogReports';
import { getFoodCatalogReviewReason } from '../../lib/foodCatalogQuality';

type NumericField = Exclude<keyof FoodCorrectionValues, 'nombre' | 'marca' | 'grupo' | 'unidad'>;
const GROUPS = [...FOOD_CATEGORIES, 'Mis Alimentos'] as const;

const NUTRIENTS = [
  ['calorias', 'Calorías (kcal)', 'caloriasBase'],
  ['proteina', 'Proteína (g)', 'proteinaBase'],
  ['carbohidratos', 'Carbohidratos (g)', 'carbohidratosBase'],
  ['grasa', 'Grasa (g)', 'grasaBase'],
] as const;

function readNumber(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export default function FoodCatalogCorrectionForm({ foodId, snapshot, ownerId = null, reportId, onSaved, onCancel }: {
  foodId: string;
  snapshot: FoodSnapshot;
  ownerId?: string | null;
  reportId?: string;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [latest, setLatest] = useState<FoodCatalogCorrection | null>(null);
  const [unit, setUnit] = useState('');
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<'load' | 'conflict' | 'invalid' | 'save' | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setProblem(null);
    getFoodCatalogCorrection(foodCorrectionKey(foodId, ownerId)).then(row => {
      if (!active) return;
      setLatest(row);
      const initialUnit = row?.unidad ?? snapshot.unidad;
      setUnit(CORRECTION_UNITS.some(([value]) => value === initialUnit) ? initialUnit : '');
    }).catch(() => { if (active) setProblem('load'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [attempt, foodId, ownerId, snapshot.unidad]);

  const candidateGroup = latest?.grupo ?? snapshot.grupo;
  const grupo = GROUPS.find(group => group === candidateGroup) ?? 'Bebidas y Varios';
  const unverifiedZeros = !latest && getFoodCatalogReviewReason({ ...snapshot, id: foodId, grupo })
    && NUTRIENTS.every(([, , field]) => snapshot[field] === 0);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || problem === 'conflict') return;
    const form = new FormData(event.currentTarget);
    function amount(field: NumericField) {
      const value = form.get(field);
      return typeof value === 'string' && value.trim() ? Number(value) : null;
    }
    const values: FoodCorrectionValues = {
      nombre: String(form.get('nombre') ?? '').trim(),
      marca: String(form.get('marca') ?? '').trim() || null,
      grupo: GROUPS.find(group => group === form.get('grupo')) ?? grupo,
      unidad: unit, cantidad_base: amount('cantidad_base')!,
      cantidad_porcion: amount('cantidad_porcion'), unidades_porcion: amount('unidades_porcion'),
      cucharas_porcion: amount('cucharas_porcion'), calorias: amount('calorias')!,
      proteina: amount('proteina')!, carbohidratos: amount('carbohidratos')!, grasa: amount('grasa')!,
    };
    if (!values.nombre || (values.unidades_porcion !== null && values.cucharas_porcion !== null)
      || ((values.unidades_porcion !== null || values.cucharas_porcion !== null) && values.cantidad_porcion === null)) {
      setProblem('invalid');
      return;
    }
    setProblem(null);
    setSaving(true);
    try {
      if (reportId) await saveFoodCatalogCorrection(reportId, latest?.version ?? 0, values);
      else await editCatalogFood(foodId, ownerId, latest?.version ?? 0, values);
      onSaved();
    } catch (error) {
      const code = (error as { code?: string })?.code;
      setProblem(code === '40001' ? 'conflict' : code === '23514' ? 'invalid' : 'save');
    } finally {
      setSaving(false);
    }
  }

  const numeric = (name: NumericField, label: string, initial: number | null | undefined, required = false) => {
    const nutrient = NUTRIENTS.some(([field]) => field === name);
    return <label key={name}>{label}
      <input name={name} type="number" inputMode="decimal" step="0.001"
        min={nutrient ? 0 : 0.001} max={name === 'calorias' ? 100000 : 10000}
        required={required} defaultValue={initial ?? ''} />
    </label>;
  };
  if (loading) return <p role="status">Cargando ficha vigente…</p>;

  return (
    <form key={attempt} className="food-catalog-correction" onSubmit={submit}>
      <h4>Corregir ficha</h4>
      <p>Ingresa los macros para la cantidad de referencia en la unidad seleccionada.</p>
      {problem !== 'load' && <fieldset disabled={saving || problem === 'conflict'}>
        <div className="food-catalog-correction-fields">
          <label>Nombre del alimento
            <input name="nombre" type="text" required maxLength={240} defaultValue={latest?.nombre ?? snapshot.nombre} />
          </label>
          <label>Marca (opcional)
            <input name="marca" type="text" maxLength={120} defaultValue={(latest ? latest.marca : snapshot.marca) ?? ''} />
          </label>
          <label>Categoría
            <select name="grupo" defaultValue={grupo}>
              {GROUPS.map(group => <option key={group}>{group}</option>)}
            </select>
          </label>
          <label>Unidad de medida
            <select required value={unit} onChange={event => setUnit(event.target.value)}>
              <option value="">Selecciona la unidad</option>
              {CORRECTION_UNITS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          {numeric('cantidad_base', 'Cantidad de referencia', latest?.cantidad_base ?? readNumber(snapshot.cantidadBase), true)}
          {NUTRIENTS.map(([name, label, field]) => numeric(name, label,
            latest?.[name] ?? (unverifiedZeros ? undefined : readNumber(snapshot[field])), true))}
          {numeric('cantidad_porcion', 'Tamaño de porción (opcional)', latest ? latest.cantidad_porcion : readNumber(snapshot.cantidadPorcion))}
          {unit === 'gr' && <>
            {numeric('unidades_porcion', 'Piezas por porción (opcional)', latest ? latest.unidades_porcion : readNumber(snapshot.unidadesPorcion))}
            {numeric('cucharas_porcion', 'Cucharas medidoras por porción (opcional)', latest ? latest.cucharas_porcion : readNumber(snapshot.cucharasPorcion))}
          </>}
        </div>
      </fieldset>}
      {problem && <p role="alert">{{
        load: 'No se pudo cargar la ficha vigente.',
        conflict: 'Otro administrador guardó una corrección. Carga la ficha vigente antes de continuar.',
        invalid: 'Revisa el nombre, los macros para la cantidad de referencia y que la porción use una sola equivalencia.',
        save: 'No se pudo guardar la corrección. Inténtalo de nuevo.',
      }[problem]}</p>}
      <div className="food-catalog-pagination">
        <button type="button" className="btn btn-ghost" disabled={saving} onClick={onCancel}>Cancelar</button>
        {problem === 'load' || problem === 'conflict'
          ? <button type="button" className="btn btn-ghost" onClick={() => setAttempt(value => value + 1)}>Cargar ficha vigente</button>
          : <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Guardando…' : 'Guardar corrección'}
          </button>}
      </div>
    </form>
  );
}
