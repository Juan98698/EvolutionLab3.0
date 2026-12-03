import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { FOOD_CATEGORIES, type FoodGroup, type FoodItem } from '../../types/nutrition.types';
import { normalizeFoodBarcode } from '../../lib/foodBarcode';
import { findFoodByBarcode, publishSharedFood } from '../../lib/sharedFoodCatalog';
import { formatFoodScoopPortion } from '../../lib/foodScoopPortion';
import { EMPTY_LABEL, LABEL_NUTRIENTS, validateSharedLabel, type LabelDraft, type NutritionLabelColumn, type NutritionLabelReading } from '../../lib/nutritionLabel';
import { calculatePortionMacros } from '../../lib/nutritionEngine';
import './SharedFoodCapture.css';

interface SharedFoodCaptureProps {
  initialBarcode: string;
  initialMode: 'barcode' | 'label';
  initialFood?: FoodItem;
  onBack: () => void;
  onSelect: (food: FoodItem) => void;
  onSave: (food: FoodItem) => Promise<void>;
  savingToLibrary: boolean;
}

type ProductStep = { name: 'product'; food: FoodItem; published?: boolean; alreadyShared?: boolean };
type Step = { name: 'barcode' } | { name: 'label'; lookupFailed?: boolean; previousProduct?: ProductStep } | ProductStep;

function labelDraft(food?: FoodItem): LabelDraft {
  return { ...EMPTY_LABEL, nombre: food?.nombre ?? '', marca: food?.marca ?? '', grupo: food?.grupo ?? 'Mis Alimentos',
    unidad: food?.unidad === 'ml' ? 'ml' : 'gr' };
}

export default function SharedFoodCapture({ initialBarcode, initialMode, initialFood, onBack, onSelect, onSave, savingToLibrary }: SharedFoodCaptureProps) {
  const [step, setStep] = useState<Step>(initialMode === 'label' ? { name: 'label' } : { name: 'barcode' });
  const [code, setCode] = useState(normalizeFoodBarcode(initialBarcode) ? initialBarcode : '');
  const [draft, setDraft] = useState<LabelDraft>(() => labelDraft(initialFood));
  const [checking, setChecking] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState('');
  const [reading, setReading] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [photoStatus, setPhotoStatus] = useState('');
  const [columns, setColumns] = useState<NutritionLabelColumn[]>([]);
  const [selectedColumn, setSelectedColumn] = useState<number | null>(null);
  const labelHeading = useRef<HTMLHeadingElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<AbortController | null>(null);
  const photoRef = useRef<AbortController | null>(null);
  const active = useRef(true);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      cameraRef.current?.abort();
      photoRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!photo) { setPhotoUrl(''); return; }
    const url = URL.createObjectURL(photo);
    setPhotoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  useEffect(() => {
    if (step.name === 'label') labelHeading.current?.focus();
  }, [step.name]);

  function closeCamera() {
    cameraRef.current?.abort();
    setCameraOpen(false);
  }

  function goBack() {
    if (step.name !== 'label' || !step.previousProduct) {
      onBack();
      return;
    }
    closeCamera();
    photoRef.current?.abort();
    setPhoto(null);
    setReading(false);
    setError('');
    setStep(step.previousProduct);
  }

  async function lookup(input: string) {
    if (checking) return;
    const gtin = normalizeFoodBarcode(input);
    if (!gtin) { setError('Revisa los dígitos del código de barras.'); return; }
    closeCamera();
    setCode(input);
    setChecking(true);
    setError('');
    try {
      const match = await findFoodByBarcode(input);
      if (!active.current) return;
      if (match.food) setStep({ name: 'product', food: match.food });
      else {
        setDraft({ ...EMPTY_LABEL, nombre: match.identity?.nombre ?? '', marca: match.identity?.marca ?? '', unidad: match.identity?.unidad ?? 'gr' });
        setStep({ name: 'label', lookupFailed: match.lookupFailed });
      }
    } finally {
      if (active.current) setChecking(false);
    }
  }

  async function openCamera() {
    const video = videoRef.current;
    if (!video || !navigator.mediaDevices?.getUserMedia) {
      setError('La cámara no está disponible en este navegador. Escribe el código que aparece en el empaque.');
      return;
    }
    cameraRef.current?.abort();
    const controller = new AbortController();
    cameraRef.current = controller;
    setCameraOpen(true);
    setError('');
    try {
      const { scanFoodBarcode } = await import('../../lib/foodBarcodeCamera');
      if (controller.signal.aborted) return;
      await scanFoodBarcode(video, controller.signal, scanned => {
        if (step.name === 'label') {
          closeCamera();
          changeCode(scanned);
        } else {
          void lookup(scanned);
        }
      });
    } catch {
      if (controller.signal.aborted) return;
      setCameraOpen(false);
      setError('No se pudo abrir la cámara. Revisa el permiso o escribe el código del empaque.');
    }
  }

  async function takePhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    const isImage = file.type ? /^image\/(?:jpeg|png|webp|bmp|avif|hei[cf])$/.test(file.type)
      : /\.(?:jpe?g|png|webp|bmp|avif|hei[cf])$/i.test(file.name);
    if (!isImage || file.size > 20 * 1024 * 1024) {
      setError('Elige una foto de hasta 20 MB, en JPG, PNG, WebP, BMP, AVIF o HEIC.');
      return;
    }
    photoRef.current?.abort();
    const controller = new AbortController();
    photoRef.current = controller;
    if (photo) applyValues({});
    setPhoto(file);
    setReviewed(false);
    setError('');
    setColumns([]);
    setSelectedColumn(null);
    setReading(true);
    setPhotoStatus('Leyendo la tabla en este dispositivo…');
    let partial: NutritionLabelReading | undefined;
    const timeout = window.setTimeout(() => {
      if (controller.signal.aborted) return;
      controller.abort();
      setReading(false);
      if (partial) presentReading(partial);
      else setPhotoStatus('La lectura tardó demasiado. Puedes copiar los valores de la foto.');
    }, 45_000);
    try {
      const { recognizeFoodLabel } = await import('../../lib/foodLabelOcr');
      if (controller.signal.aborted) return;
      const result = await recognizeFoodLabel(file, controller.signal, result => { partial = result; });
      if (controller.signal.aborted) return;
      presentReading(result);
    } catch {
      if (!controller.signal.aborted) {
        if (partial) presentReading(partial);
        else setPhotoStatus('Puedes copiar las cifras de la foto o tomar otra para intentar la lectura.');
      }
    } finally {
      clearTimeout(timeout);
      if (!controller.signal.aborted) setReading(false);
    }
  }

  function presentReading(result: NutritionLabelReading) {
    const foundValues = LABEL_NUTRIENTS.some(([key]) => result.values[key] !== undefined);
    const choices = result.columns?.filter(column => LABEL_NUTRIENTS.some(([key]) => column.values[key] !== undefined)) ?? [];
    if (result.multipleColumns && choices.length) {
      setColumns(choices);
      applyValues({});
      setPhotoStatus('Elige la columna que quieres usar. Los datos que no se pudieron leer quedan en blanco.');
    } else if (foundValues) {
      applyValues(result.values);
      setPhotoStatus('Revisa las cifras sugeridas y completa los campos que falten.');
    } else {
      setPhotoStatus(result.multipleColumns ? 'No pude asignar las cifras a sus columnas. Puedes copiar una columna completa de la foto en el formulario.'
        : 'No pude leer los valores. Acerca la cámara hasta que la tabla llene el encuadre o copia los valores de la foto.');
    }
  }

  function applyValues(values: NutritionLabelColumn['values']) {
    setDraft(previous => ({ ...previous, cantidad_base: '', unidad: initialFood?.unidad === 'ml' ? 'ml' : 'gr',
      calorias: '', proteina: '', carbohidratos: '', grasa: '', cucharasPorcion: undefined, ...values }));
    setReviewed(false);
    setError('');
  }

  function selectColumn(column: NutritionLabelColumn, index: number) {
    setSelectedColumn(index);
    applyValues(column.values);
    const missing = LABEL_NUTRIENTS.filter(([key]) => column.values[key] === undefined)
      .map(([, name]) => name.split(' (')[0].toLowerCase());
    if (missing.length) {
      const fields = [missing.slice(0, -1).join(', '), missing.at(-1)].filter(Boolean).join(' y ');
      setPhotoStatus(`Revisa ${fields} en esta columna. Esos campos necesitan una cifra legible en la etiqueta.`);
    } else {
      setPhotoStatus('Compara las cifras y la cantidad de referencia con la columna elegida antes de guardar.');
    }
  }

  function enterManually() {
    photoRef.current?.abort();
    setReading(false);
    setPhotoStatus('Copia los valores de una sola columna en el formulario.');
  }

  function changeCode(value: string) {
    setCode(value);
    setReviewed(false);
    setError('');
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step.name !== 'label' || !photo || !reviewed || saving || reading) return;
    setError('');
    setSaving(true);
    try {
      const result = await publishSharedFood(validateSharedLabel(code, draft));
      if (active.current) setStep({ name: 'product', food: result.food, published: !result.existing, alreadyShared: result.existing });
    } catch (error) {
      if (active.current) setError(error instanceof Error ? error.message : 'No se pudo guardar la ficha.');
    } finally {
      if (active.current) setSaving(false);
    }
  }

  function changeDraft<K extends keyof LabelDraft>(key: K, value: LabelDraft[K]) {
    setDraft(previous => ({ ...previous, [key]: value }));
    setReviewed(false);
    setError('');
  }

  const product = step.name === 'product' ? step.food : null;
  const serving = product?.cantidadPorcion && product.cantidadPorcion !== product.cantidadBase
    ? calculatePortionMacros(product, product.cantidadPorcion) : null;
  const unit = product?.unidad === 'gr' ? 'g' : product?.unidad;
  const reviewedGrams = Number(draft.cantidad_base.replace(',', '.'));
  const cameraButton = cameraOpen ? <button type="button" className="btn btn-ghost" onClick={closeCamera}>Cerrar cámara</button>
    : <button type="button" className="btn btn-ghost" disabled={checking || saving} onClick={() => void openCamera()}>
      {step.name === 'label' ? 'Escanear código de barras' : 'Activar cámara'}
    </button>;
  const video = <video ref={videoRef} hidden={!cameraOpen} autoPlay muted playsInline aria-label="Vista de la cámara para escanear el código" />;
  const barcodeInput = <label>Código de barras del empaque<input value={code} inputMode="numeric" maxLength={24} autoComplete="off"
    onChange={event => changeCode(event.target.value)} required /></label>;

  return <section className="shared-food-capture" aria-label="Ficha de supermercado">
    <button className="food-selector-label-entry shared-food-back" type="button" disabled={saving || savingToLibrary} onClick={goBack}>
      {step.name === 'label' && step.previousProduct ? 'Volver a la ficha' : 'Volver a Supermercado'}
    </button>
    {step.name === 'barcode' && <>
      <h3>Código de barras</h3>
      <form onSubmit={event => { event.preventDefault(); void lookup(code); }}>
        {barcodeInput}
        <div className="shared-food-actions">
          <button type="submit" className="btn btn-primary" disabled={checking}>{checking ? 'Buscando…' : 'Consultar producto'}</button>
          {cameraButton}
        </div>
        {video}
      </form>
    </>}

    {step.name === 'label' && <>
      <h3 ref={labelHeading} tabIndex={-1}>Registrar tabla nutricional</h3>
      <p>{code ? `Código ${code}. ` : ''}Encuadra la tabla completa, incluidos los encabezados y el tamaño de la porción. Usa buena luz y evita reflejos.</p>
      {step.lookupFailed && <p role="status">Una fuente del catálogo no respondió. Puedes continuar con la etiqueta del empaque.</p>}
      <div className="shared-food-actions">
        <button type="button" className="btn btn-primary" disabled={saving} onClick={() => { closeCamera(); photoInput.current?.click(); }}>{photo ? 'Tomar otra foto' : 'Tomar foto'}</button>
        <button type="button" className="btn btn-ghost" disabled={saving} onClick={() => { closeCamera(); imageInput.current?.click(); }}>Elegir imagen</button>
        <input hidden ref={photoInput} type="file" accept="image/*" capture="environment" aria-label="Foto de la tabla nutricional" onChange={takePhoto} disabled={saving} />
        <input hidden ref={imageInput} type="file" accept="image/*" aria-label="Imagen de la tabla nutricional" onChange={takePhoto} disabled={saving} />
      </div>
      {photoUrl && <img className="shared-food-preview" src={photoUrl} alt="Tabla nutricional fotografiada" />}
      {photoStatus && <p role="status">{photoStatus}</p>}
      {reading && <button type="button" className="btn btn-ghost" onClick={enterManually}>Ingresar valores manualmente</button>}
      {columns.length > 0 && (
        <fieldset className="shared-food-columns" disabled={saving}>
          <legend>Columna de la etiqueta</legend>
          {columns.map((column, index) => <label className="shared-food-confirm" key={column.label}>
            <input type="radio" name="nutrition-label-column" checked={selectedColumn === index} onChange={() => selectColumn(column, index)} />{column.label}
          </label>)}
        </fieldset>
      )}
      <form onSubmit={save}>
        <fieldset disabled={reading || saving}>
          <legend>Datos para revisar</legend>
          {barcodeInput}
          {(!normalizeFoodBarcode(code) || cameraOpen) && cameraButton}
          {video}
          <label>Nombre del producto<input value={draft.nombre} maxLength={120} required onChange={event => changeDraft('nombre', event.target.value)} /></label>
          <label>Marca<input value={draft.marca} maxLength={80} onChange={event => changeDraft('marca', event.target.value)} /></label>
          <label>Categoría<select value={draft.grupo} onChange={event => changeDraft('grupo', event.target.value as FoodGroup)}>
            <option value="Mis Alimentos">Sin clasificar</option>
            {FOOD_CATEGORIES.map(category => <option key={category}>{category}</option>)}
          </select></label>
          <div className="shared-food-grid">
            <label>Cantidad de referencia<input value={draft.cantidad_base} inputMode="decimal" required onChange={event => changeDraft('cantidad_base', event.target.value)} /></label>
            <label>Unidad<select value={draft.unidad} onChange={event => changeDraft('unidad', event.target.value as LabelDraft['unidad'])}>
              <option value="gr">Gramos</option><option value="ml">Mililitros</option>
            </select></label>
            {LABEL_NUTRIENTS.map(([key, label]) => <label key={key}>{label}<input value={draft[key]} inputMode="decimal" required onChange={event => changeDraft(key, event.target.value)} /></label>)}
          </div>
          {!columns.length && draft.cucharasPorcion && draft.unidad === 'gr' && reviewedGrams > 0 && (
            <p>{formatFoodScoopPortion(reviewedGrams, draft.cucharasPorcion)}</p>
          )}
          <label className="shared-food-confirm"><input type="checkbox" required checked={reviewed} disabled={!photo || (columns.length > 0 && selectedColumn === null)}
            onChange={event => setReviewed(event.target.checked)} />Revisé los valores y la porción de la etiqueta. La ficha podrá usarse por otros entrenadores.</label>
        </fieldset>
        <button type="submit" className="btn btn-primary" disabled={!reviewed || saving || reading}>{saving ? 'Guardando…' : 'Guardar ficha compartida'}</button>
      </form>
    </>}

    {step.name === 'product' && <div className="shared-food-result">
      <h3>{step.food.nombre}</h3>
      <p role="status">{step.published ? 'Ficha guardada. Otros entrenadores ya pueden encontrarla.'
        : step.alreadyShared ? 'Ya existe una ficha compartida para este código.' : step.food.fuente}</p>
      {step.food.cucharasPorcion && step.food.cantidadPorcion === step.food.cantidadBase
        ? <p>{formatFoodScoopPortion(step.food.cantidadBase, step.food.cucharasPorcion)}</p>
        : <p>Por {step.food.cantidadBase} {unit}{step.food.cantidadPorcion === step.food.cantidadBase ? ' · 1 porción' : ''}</p>}
      <p>{step.food.caloriasBase} kcal · P {step.food.proteinaBase} g · C {step.food.carbohidratosBase} g · G {step.food.grasaBase} g</p>
      {serving && <div className="shared-food-serving">
        <p>{step.food.cucharasPorcion
          ? formatFoodScoopPortion(step.food.cantidadPorcion!, step.food.cucharasPorcion)
          : `Porción del envase (${step.food.cantidadPorcion} ${unit})`}</p>
        <p>{serving.calorias} kcal · P {serving.proteina} g · C {serving.carbohidratos} g · G {serving.grasa} g</p>
      </div>}
      <div className="shared-food-actions shared-food-result-actions">
        <button className="btn btn-primary" type="button" disabled={savingToLibrary} onClick={() => onSelect(step.food)}>Usar producto</button>
        <button className="btn btn-ghost" type="button" disabled={savingToLibrary} onClick={() => void onSave(step.food)}>
          {savingToLibrary ? 'Guardando…' : 'Guardar en mi biblioteca'}
        </button>
        <button className="btn btn-ghost" type="button" disabled={savingToLibrary} onClick={() => {
          setCode(step.food.codigoBarras || code);
          setDraft(labelDraft(step.food));
          setPhoto(null);
          setPhotoStatus('');
          setColumns([]);
          setSelectedColumn(null);
          setReviewed(false);
          setStep({ name: 'label', previousProduct: step });
        }}>Fotografiar tabla nutricional</button>
      </div>
    </div>}
    {error && <p className="shared-food-error" role="alert">{error}</p>}
  </section>;
}
