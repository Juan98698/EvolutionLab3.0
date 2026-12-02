import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { FOOD_CATEGORIES, type FoodGroup, type FoodItem } from '../../types/nutrition.types';
import { normalizeFoodBarcode } from '../../lib/foodBarcode';
import { findFoodByBarcode, publishSharedFood } from '../../lib/sharedFoodCatalog';
import { EMPTY_LABEL, LABEL_NUTRIENTS, readNutritionLabel, validateSharedLabel, type LabelDraft } from '../../lib/nutritionLabel';
import { calculatePortionMacros } from '../../lib/nutritionEngine';
import './SharedFoodCapture.css';

interface SharedFoodCaptureProps {
  initialBarcode: string;
  onBack: () => void;
  onSelect: (food: FoodItem) => void;
  onSave: (food: FoodItem) => Promise<void>;
  savingToLibrary: boolean;
}

type Step = { name: 'barcode' } | { name: 'label'; code: string; lookupFailed: boolean }
  | { name: 'product'; food: FoodItem; published?: boolean; alreadyShared?: boolean };

export default function SharedFoodCapture({ initialBarcode, onBack, onSelect, onSave, savingToLibrary }: SharedFoodCaptureProps) {
  const [step, setStep] = useState<Step>({ name: 'barcode' });
  const [code, setCode] = useState(normalizeFoodBarcode(initialBarcode) ? initialBarcode : '');
  const [draft, setDraft] = useState<LabelDraft>(EMPTY_LABEL);
  const [checking, setChecking] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState('');
  const [reading, setReading] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [photoStatus, setPhotoStatus] = useState('');
  const videoRef = useRef<HTMLVideoElement>(null);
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

  function closeCamera() {
    cameraRef.current?.abort();
    setCameraOpen(false);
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
        setStep({ name: 'label', code: gtin, lookupFailed: match.lookupFailed });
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
      await scanFoodBarcode(video, controller.signal, scanned => { void lookup(scanned); });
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
    if (!/^image\/(?:jpeg|png|webp|bmp|avif|heic|heif)$/.test(file.type) || file.size > 20 * 1024 * 1024) {
      setError('Elige una foto de hasta 20 MB, en JPG, PNG, WebP, BMP, AVIF o HEIC.');
      return;
    }
    photoRef.current?.abort();
    const controller = new AbortController();
    photoRef.current = controller;
    setPhoto(file);
    setReviewed(false);
    setError('');
    setDraft(previous => ({ ...previous, cantidad_base: '', calorias: '', proteina: '', carbohidratos: '', grasa: '' }));
    setReading(true);
    setPhotoStatus('Leyendo la tabla en este dispositivo…');
    const timeout = window.setTimeout(() => {
      if (controller.signal.aborted) return;
      controller.abort();
      setReading(false);
      setPhotoStatus('La lectura tardó demasiado. Puedes copiar los valores de la foto.');
    }, 30_000);
    try {
      const { recognizeFoodLabel } = await import('../../lib/foodLabelOcr');
      if (controller.signal.aborted) return;
      const text = await recognizeFoodLabel(file, controller.signal);
      if (controller.signal.aborted) return;
      const { values, multipleColumns } = readNutritionLabel(text);
      setDraft(previous => ({ ...previous, ...values }));
      setPhotoStatus(multipleColumns ? 'La tabla tiene varias columnas. Copia las cuatro cifras de una sola columna.'
        : Object.keys(values).length ? 'Revisa las cifras sugeridas y completa los campos que falten.'
          : 'No se pudo leer la tabla con claridad. Copia las cifras de la foto o toma otra.');
    } catch {
      if (!controller.signal.aborted) setPhotoStatus('Puedes copiar las cifras de la foto o tomar otra para intentar la lectura.');
    } finally {
      clearTimeout(timeout);
      if (!controller.signal.aborted) setReading(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step.name !== 'label' || !photo || !reviewed || saving || reading) return;
    setError('');
    setSaving(true);
    try {
      const result = await publishSharedFood(validateSharedLabel(step.code, draft));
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

  return <section className="shared-food-capture" aria-label="Ficha de supermercado">
    <button className="food-selector-label-entry shared-food-back" type="button" onClick={onBack}>Volver a Supermercado</button>
    {step.name === 'barcode' && <>
      <h3>Código de barras</h3>
      <form onSubmit={event => { event.preventDefault(); void lookup(code); }}>
        <label>Código de barras del empaque<input value={code} inputMode="numeric" maxLength={24} autoComplete="off"
          onChange={event => { setCode(event.target.value); setError(''); }} required /></label>
        <div className="shared-food-actions">
          <button type="submit" className="btn btn-primary" disabled={checking}>{checking ? 'Buscando…' : 'Consultar producto'}</button>
          {cameraOpen ? <button type="button" className="btn btn-ghost" onClick={closeCamera}>Cerrar cámara</button>
            : <button type="button" className="btn btn-ghost" disabled={checking} onClick={() => void openCamera()}>Activar cámara</button>}
        </div>
        <video ref={videoRef} hidden={!cameraOpen} autoPlay muted playsInline aria-label="Vista de la cámara para escanear el código" />
      </form>
    </>}

    {step.name === 'label' && <>
      <h3>Registrar tabla nutricional</h3>
      <p>Código {code}. Toma una foto legible y confirma los valores de una sola columna.</p>
      {step.lookupFailed && <p role="status">Una fuente del catálogo no respondió. Puedes continuar con la etiqueta del empaque.</p>}
      <label className="shared-food-file">
        Foto de la tabla nutricional
        <input type="file" accept="image/*" capture="environment" onChange={takePhoto} disabled={saving} />
      </label>
      {photoUrl && <img className="shared-food-preview" src={photoUrl} alt="Tabla nutricional fotografiada" />}
      {photoStatus && <p role="status">{photoStatus}</p>}
      <form onSubmit={save}>
        <fieldset disabled={reading || saving}>
          <legend>Datos para revisar</legend>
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
          <label className="shared-food-confirm"><input type="checkbox" required checked={reviewed} disabled={!photo}
            onChange={event => setReviewed(event.target.checked)} />Revisé los valores y la porción de la etiqueta. La ficha podrá usarse por otros entrenadores.</label>
        </fieldset>
        <button type="submit" className="btn btn-primary" disabled={!reviewed || saving || reading}>{saving ? 'Guardando…' : 'Guardar ficha compartida'}</button>
      </form>
    </>}

    {step.name === 'product' && <div className="shared-food-result">
      <h3>{step.food.nombre}</h3>
      <p role="status">{step.published ? 'Ficha guardada. Otros entrenadores ya pueden encontrarla.'
        : step.alreadyShared ? 'Ya existe una ficha compartida para este código.' : step.food.fuente}</p>
      <p>Por {step.food.cantidadBase} {unit}{step.food.cantidadPorcion === step.food.cantidadBase ? ' · 1 porción' : ''}</p>
      <p>{step.food.caloriasBase} kcal · P {step.food.proteinaBase} g · C {step.food.carbohidratosBase} g · G {step.food.grasaBase} g</p>
      {serving && <div className="shared-food-serving">
        <p>Porción del envase ({step.food.cantidadPorcion} {unit})</p>
        <p>{serving.calorias} kcal · P {serving.proteina} g · C {serving.carbohidratos} g · G {serving.grasa} g</p>
      </div>}
      <div className="shared-food-actions shared-food-result-actions">
        <button className="btn btn-primary" type="button" disabled={savingToLibrary} onClick={() => onSelect(step.food)}>Usar producto</button>
        <button className="btn btn-ghost" type="button" disabled={savingToLibrary} onClick={() => void onSave(step.food)}>
          {savingToLibrary ? 'Guardando…' : 'Guardar en mi biblioteca'}
        </button>
      </div>
    </div>}
    {error && <p className="shared-food-error" role="alert">{error}</p>}
  </section>;
}
