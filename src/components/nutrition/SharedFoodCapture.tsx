import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { FOOD_CATEGORIES, type FoodGroup, type FoodItem } from '../../types/nutrition.types';
import { getPrintedPackagedFoodColumns } from '../../data/packagedFoodLabels';
import { normalizeFoodBarcode } from '../../lib/foodBarcode';
import { findFoodByBarcode, hasBarcodeMacros, hasBarcodeNutrition, publishSharedFood, toSharedFood } from '../../lib/sharedFoodCatalog';
import type { BarcodeFoodLookup } from '../../lib/openFoodFacts';
import { formatFoodScoopPortion } from '../../lib/foodScoopPortion';
import { formatFoodUnitServing, getFoodGramsPerUnit } from '../../lib/foodUnitPortion';
import { applyLabelSuggestion, completeMatchingLabelColumns, EMPTY_LABEL, isFoodLabelPhoto, LABEL_NUTRIENTS, missingLabelFields, validateSharedLabel, type LabelDraft, type NutritionLabelColumn, type NutritionLabelReading } from '../../lib/nutritionLabel';
import { calculatePortionMacros } from '../../lib/nutritionEngine';
import { BarcodeFoodPreview } from './BarcodeFoodPreview';
import './SharedFoodCapture.css';

interface SharedFoodCaptureProps {
  initialBarcode: string;
  initialMode: 'barcode' | 'label';
  initialFood?: FoodItem;
  initialIdentity?: BarcodeFoodLookup | null;
  library: FoodItem[];
  sharedCatalog: boolean;
  onBack: () => void;
  onSelect: (food: FoodItem) => void;
  onSave: (food: FoodItem, update?: boolean) => Promise<void>;
  onPersonalBarcode?: (code: string, match: Awaited<ReturnType<typeof findFoodByBarcode>>) => void;
  savingToLibrary: boolean;
}

type ProductStep = { name: 'product'; food: FoodItem; published?: boolean; alreadyShared?: boolean; lookupStartedAt?: number };
type IncompleteStep = { name: 'incomplete'; identity: BarcodeFoodLookup; lookupFailed: boolean };
type ResultStep = ProductStep | IncompleteStep;
type Step = { name: 'barcode' } | { name: 'label'; lookupFailed?: boolean; previousProduct?: ResultStep } | ResultStep;
type VerifiedDraftField = 'cantidad_base' | 'cantidadPorcion' | (typeof LABEL_NUTRIENTS)[number][0];
const aiLabelEnabled = import.meta.env.VITE_NUTRITION_LABEL_AI === 'true';

function labelDraft(food?: FoodItem, identity?: BarcodeFoodLookup | null): LabelDraft {
  if (food && (food.unidad === 'ml' || food.unidad === 'gr')) {
    return { ...EMPTY_LABEL, nombre: food.nombre, marca: food.marca ?? '', grupo: food.grupo, unidad: food.unidad,
      cantidad_base: String(food.cantidadBase), cantidadPorcion: food.cantidadPorcion === undefined ? undefined : String(food.cantidadPorcion), cucharasPorcion: food.cucharasPorcion,
      calorias: String(food.caloriasBase), proteina: String(food.proteinaBase), carbohidratos: String(food.carbohidratosBase), grasa: String(food.grasaBase) };
  }
  if (food) return { ...EMPTY_LABEL, nombre: food.nombre, marca: food.marca ?? '', grupo: food.grupo };
  return { ...EMPTY_LABEL, nombre: identity?.nombre ?? '', marca: identity?.marca ?? '', unidad: identity?.unidad ?? '',
    cantidadPorcion: identity?.cantidadPorcion === undefined ? undefined : String(identity.cantidadPorcion),
    ...(identity?.unidad === 'ml' && { grupo: 'Bebidas y Varios' }), ...identity?.nutrition };
}

export default function SharedFoodCapture({ initialBarcode, initialMode, initialFood, initialIdentity, library, sharedCatalog, onBack, onSelect, onSave, onPersonalBarcode, savingToLibrary }: SharedFoodCaptureProps) {
  const [step, setStep] = useState<Step>(initialMode === 'label' ? { name: 'label' } : { name: 'barcode' });
  const [code, setCode] = useState(normalizeFoodBarcode(initialBarcode) ? initialBarcode : '');
  const [draft, setDraft] = useState<LabelDraft>(() => labelDraft(initialFood, initialIdentity));
  const [catalogDraft, setCatalogDraft] = useState<LabelDraft | null>(() => initialFood || initialIdentity ? labelDraft(initialFood, initialIdentity) : null);
  const [catalogFood, setCatalogFood] = useState(initialFood);
  const [checking, setChecking] = useState(false);
  const [searchingExternal, setSearchingExternal] = useState(false);
  const [cameraStatus, setCameraStatus] = useState<'opening' | 'ready' | null>(null);
  const cameraOpen = cameraStatus !== null;
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState('');
  const [reading, setReading] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [acceptedAiReading, setAcceptedAiReading] = useState<NutritionLabelReading | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [photoStatus, setPhotoStatus] = useState('');
  const [columns, setColumns] = useState<NutritionLabelColumn[]>([]);
  const [selectedColumn, setSelectedColumn] = useState<number | null>(null);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<AbortController | null>(null);
  const cameraTiming = useRef<{ startedAt: number; readyAt?: number } | null>(null);
  const lastMeasuredLookup = useRef<number>();
  const photoRef = useRef<AbortController | null>(null);
  const active = useRef(true);
  const printedCatalog = getPrintedPackagedFoodColumns(catalogFood, code);
  const catalogDefaults = printedCatalog ? null : catalogDraft;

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
    if (step.name === 'barcode') return;
    const heading = stepHeading.current;
    const panel = heading?.closest('.food-selector-scroll');
    if (panel) panel.scrollTop = 0;
    heading?.focus({ preventScroll: true });
  }, [step.name]);

  useEffect(() => {
    if (step.name !== 'product' || step.lookupStartedAt === undefined || step.lookupStartedAt === lastMeasuredLookup.current) return;
    lastMeasuredLookup.current = step.lookupStartedAt;
    performance.measure('nutrition:barcode:product', { start: step.lookupStartedAt });
  }, [step]);

  function closeCamera() {
    cameraRef.current?.abort();
    cameraTiming.current = null;
    setCameraStatus(null);
  }

  function cameraReady() {
    const timing = cameraTiming.current;
    if (!timing || timing.readyAt !== undefined) return;
    timing.readyAt = performance.now();
    performance.measure('nutrition:barcode:camera', { start: timing.startedAt, end: timing.readyAt });
    setCameraStatus('ready');
  }

  function reportExternalLookup() {
    if (active.current) setSearchingExternal(true);
  }

  function goBack() {
    if (step.name !== 'label' || !step.previousProduct) {
      onBack();
      return;
    }
    closeCamera();
    photoRef.current?.abort();
    setPhoto(null);
    setAcceptedAiReading(null);
    setReading(false);
    setError('');
    setStep(step.previousProduct);
  }

  async function lookup(input: string, lookupStartedAt = performance.now()) {
    if (checking) return;
    const gtin = normalizeFoodBarcode(input);
    if (!gtin) { setError('Revisa los dígitos del código de barras.'); return; }
    closeCamera();
    setCode(input);
    setChecking(true);
    setSearchingExternal(false);
    setError('');
    try {
      const match = await findFoodByBarcode(input, library, sharedCatalog, reportExternalLookup);
      if (!active.current) return;
      if (onPersonalBarcode) onPersonalBarcode(gtin, match);
      else if (match.food && hasBarcodeMacros(match.food)) setStep({ name: 'product', food: match.food, lookupStartedAt });
      else if (match.identity) setStep({ name: 'incomplete', identity: match.identity, lookupFailed: match.lookupFailed });
      else {
        setDraft(EMPTY_LABEL);
        setCatalogDraft(null);
        setCatalogFood(undefined);
        setStep({ name: 'label', lookupFailed: match.lookupFailed });
      }
    } finally {
      if (active.current) setChecking(false);
    }
  }

  function editResult(result: ResultStep) {
    const prefill = result.name === 'product' ? labelDraft(result.food) : labelDraft(undefined, result.identity);
    setDraft(prefill);
    setCatalogDraft(prefill);
    setCatalogFood(result.name === 'product' ? result.food : undefined);
    setPhoto(null);
    setPhotoStatus('');
    setColumns([]);
    setSelectedColumn(null);
    setReviewed(false);
    setError('');
    setStep({ name: 'label', previousProduct: result, lookupFailed: result.name === 'incomplete' && result.lookupFailed });
  }

  async function identifyLabel(input: string) {
    closeCamera();
    changeCode(input);
    setChecking(true);
    setSearchingExternal(false);
    try {
      const { identity, food, lookupFailed } = await findFoodByBarcode(input, library, sharedCatalog, reportExternalLookup);
      if (!active.current) return;
      if (!identity && !food) {
        setError(lookupFailed ? 'No se pudo consultar este código. Puedes completar la ficha con el envase.'
          : 'El catálogo aún no tiene este código. Completa la ficha con el envase.');
        return;
      }
      const prefill = labelDraft(food, identity);
      setCatalogDraft(prefill);
      setCatalogFood(food);
      const printed = getPrintedPackagedFoodColumns(food, input);
      setDraft(previous => {
        const hasValues = previous.cantidad_base || LABEL_NUTRIENTS.some(([key]) => previous[key]) || columns.length > 0;
        let values = { ...prefill, unidad: previous.unidad || prefill.unidad };
        if (hasValues) {
          const known: NutritionLabelColumn['values'] = {};
          for (const [key] of LABEL_NUTRIENTS) if (previous[key]) known[key] = previous[key];
          if (previous.unidad && previous.cantidad_base) Object.assign(known, { unidad: previous.unidad, cantidad_base: previous.cantidad_base });
          values = { ...previous, ...applyLabelSuggestion(known, printed ? null : prefill),
            cantidadPorcion: previous.cantidadPorcion || (!printed && previous.unidad === prefill.unidad ? prefill.cantidadPorcion : undefined) };
        }
        return { ...values, nombre: previous.nombre || prefill.nombre, marca: previous.marca || prefill.marca,
          grupo: previous.grupo === 'Mis Alimentos' ? prefill.grupo : previous.grupo };
      });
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
    const { signal } = controller;
    cameraTiming.current = { startedAt: performance.now() };
    setCameraStatus('opening');
    setError('');
    try {
      // Start the camera permission request alongside the decoder download.
      const facingMode = { ideal: 'environment' };
      const preview = navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
      }).catch((error: unknown) => {
        if (signal.aborted || !(error instanceof Error) ||
            !['UnknownError', 'OverconstrainedError'].includes(error.name)) throw error;
        return navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode } });
      }).then(async stream => {
        const stop = () => {
          stream.getTracks().forEach(track => track.stop());
          if (video.srcObject === stream) video.srcObject = null;
        };
        if (signal.aborted) { stop(); return; }
        signal.addEventListener('abort', stop, { once: true });
        video.srcObject = stream;
        await video.play();
      });
      const [{ scanFoodBarcode }] = await Promise.all([import('../../lib/foodBarcodeCamera'), preview]);
      if (signal.aborted) return;
      await scanFoodBarcode(video, signal, scanned => {
        const readAt = performance.now();
        const readyAt = cameraTiming.current?.readyAt;
        if (readyAt !== undefined) performance.measure('nutrition:barcode:decode', { start: readyAt, end: readAt });
        if (step.name === 'label') {
          void identifyLabel(scanned);
        } else {
          void lookup(scanned, readAt);
        }
      });
    } catch {
      if (signal.aborted) return;
      closeCamera();
      setError('No se pudo abrir la cámara. Revisa el permiso o escribe el código del empaque.');
    }
  }

  async function takePhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    if (!isFoodLabelPhoto(file)) {
      setError('Elige una foto de hasta 20 MB, en JPG, PNG, WebP, BMP, AVIF o HEIC.');
      return;
    }
    photoRef.current?.abort();
    const controller = new AbortController();
    photoRef.current = controller;
    setPhoto(file);
    setReviewed(false);
    setAcceptedAiReading(null);
    setError('');
    setColumns([]);
    setSelectedColumn(null);
    setReading(true);
    let partial: NutritionLabelReading | undefined;
    let timeout: number | undefined;
    try {
      if (aiLabelEnabled && navigator.onLine) {
        setPhotoStatus('Leyendo la tabla con Gemini…');
        const ai = await import('../../lib/foodLabelAi')
          .then(({ readFoodLabelWithAi }) => readFoodLabelWithAi(file, controller.signal))
          .catch(() => undefined);
        if (controller.signal.aborted) return;
        if (ai) {
          if (!ai.reading) {
            applyValues({});
            setPhotoStatus('No pude confirmar las cifras o el tamaño de porción. Encuadra la tabla completa y toma otra foto, o escribe los datos impresos.');
            return;
          }
          const { reading: suggestion, autoAccept } = ai;
          const { values, serving } = suggestion;
          if (suggestion.multipleColumns && suggestion.columns) {
            setColumns(suggestion.columns);
            const selected = suggestion.columns.findIndex(column =>
              column.values.cantidad_base === values.cantidad_base && column.values.unidad === values.unidad &&
              LABEL_NUTRIENTS.every(([key]) => column.values[key] === values[key]));
            setSelectedColumn(selected >= 0 ? selected : 0);
          }
          applyValues(values, serving?.cantidad_base);
          setAcceptedAiReading(autoAccept ? suggestion : null);
          const missing = !serving || LABEL_NUTRIENTS.some(([key]) => values[key] === undefined);
          setPhotoStatus(autoAccept ? 'Tabla leída y validada automáticamente.' : missing
            ? 'Revisa las cifras sugeridas y completa los campos que falten.'
            : 'Revisa las cifras y la porción antes de guardar.');
          return;
        }
      }
      setPhotoStatus('Leyendo la tabla en este dispositivo…');
      timeout = window.setTimeout(() => {
        if (controller.signal.aborted) return;
        controller.abort();
        setReading(false);
        if (partial) presentReading(partial);
        else setPhotoStatus('La lectura tardó demasiado. Puedes copiar los valores de la foto.');
      }, 45_000);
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
      setPhotoStatus('Elige la columna que quieres usar. Los datos que no se pudieron leer quedan en blanco.');
    } else if (foundValues) {
      applyValues(result.values, result.serving?.unidad === result.values.unidad ? result.serving?.cantidad_base : undefined);
      setPhotoStatus('Revisa las cifras sugeridas y completa los campos que falten.');
    } else {
      setPhotoStatus(result.multipleColumns ? 'No pude asignar las cifras a sus columnas. Puedes copiar una columna completa de la foto en el formulario.'
        : 'No pude leer los valores. Acerca la cámara hasta que la tabla llene el encuadre o copia los valores de la foto.');
    }
  }

  function applyValues(values: NutritionLabelColumn['values'], serving?: string) {
    const completed = applyLabelSuggestion(values, catalogDefaults);
    setDraft(previous => ({ ...previous,
      grupo: previous.grupo === 'Mis Alimentos' && values.unidad === 'ml' ? 'Bebidas y Varios' : previous.grupo,
      cantidad_base: completed.cantidad_base ?? '',
      unidad: completed.unidad ?? catalogDefaults?.unidad ?? '',
      calorias: completed.calorias ?? '',
      proteina: completed.proteina ?? '',
      carbohidratos: completed.carbohidratos ?? '',
      grasa: completed.grasa ?? '',
      cucharasPorcion: completed.cucharasPorcion,
      cantidadPorcion: serving ?? (values.unidad && values.unidad === catalogDefaults?.unidad ? catalogDefaults.cantidadPorcion : undefined),
    }));
    setReviewed(false);
    setError('');
  }

  function selectColumn(column: NutritionLabelColumn, index: number) {
    setSelectedColumn(index);
    const portion = columns.find(({ label, values }) => (label.startsWith('Por porción') || values.cucharasPorcion) && values.cantidad_base);
    const volumeBase = columns.some(choice => choice.label === 'Por 100 ml');
    const unit = column.values.unidad ?? (volumeBase && column.label === 'Por porción' ? 'ml' : undefined);
    const serving = portion?.values.unidad === unit ? portion?.values.cantidad_base : undefined;
    const values = { ...column.values, ...(unit && { unidad: unit }) };
    applyValues(values, serving);
    const completed = applyLabelSuggestion(values, catalogDefaults);
    const missing = LABEL_NUTRIENTS.filter(([key]) => completed[key] === undefined)
      .map(([, name]) => name.split(' (')[0].toLowerCase());
    if (missing.length) {
      const fields = [missing.slice(0, -1).join(', '), missing.at(-1)].filter(Boolean).join(' y ');
      setPhotoStatus(`Revisa ${fields} en esta columna. Esos campos necesitan una cifra legible en la etiqueta.`);
    } else {
      setPhotoStatus(acceptedAiReading ? 'Tabla leída y validada automáticamente.' : 'Compara las cifras y la cantidad de referencia con la columna elegida antes de guardar.');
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
    if (!sharedCatalog || step.name !== 'label' || !photo || !canSave || saving) return;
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

  async function saveReviewedToLibrary() {
    if (!canSave || saving || savingToLibrary) return;
    setError('');
    try {
      const food = toSharedFood(validateSharedLabel(code, draft));
      await onSave({ ...food, fuente: automaticallyAccepted ? 'Etiqueta validada automáticamente' : 'Etiqueta revisada' }, true);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'No se pudo guardar el alimento.');
    }
  }

  function changeDraft<K extends keyof LabelDraft>(key: K, value: LabelDraft[K]) {
    const portionSelected = selectedColumn !== null && columns[selectedColumn]?.label.startsWith('Por porción');
    setDraft(previous => ({ ...previous, [key]: value, ...(key === 'unidad' && { cantidadPorcion: undefined, cucharasPorcion: undefined }),
      ...(key === 'cantidad_base' && (portionSelected || previous.cucharasPorcion) && {
        cantidadPorcion: String(value),
      }), ...(key === 'cantidadPorcion' && (portionSelected || previous.cucharasPorcion) && {
        cantidad_base: String(value),
      }) }));
    setReviewed(false);
    setError('');
  }

  const product = step.name === 'product' ? step.food : null;
  const hasPortion = product && hasBarcodeNutrition(product);
  const serving = product?.cantidadPorcion && product.cantidadPorcion !== product.cantidadBase
    ? calculatePortionMacros(product, product.cantidadPorcion) : null;
  const unitServing = product?.unidadesPorcion && product.cantidadPorcion && getFoodGramsPerUnit(product)
    ? formatFoodUnitServing(product.unidadesPorcion, product.cantidadPorcion) : undefined;
  const unit = product?.unidad === 'gr' ? 'g' : product?.unidad;
  const reviewedGrams = Number(draft.cantidad_base.replace(',', '.'));
  const servingSuggestion = selectedColumn === null ? undefined : columns[selectedColumn];
  const suggestedAmount = servingSuggestion?.suggestedAmount;
  const matchedColumns = step.name === 'label' && selectedColumn !== null ? completeMatchingLabelColumns(columns, printedCatalog) : undefined;
  const matched = selectedColumn === null ? undefined : matchedColumns?.[selectedColumn]?.values;
  const matchedServing = matchedColumns?.find(column => column.label.startsWith('Por porción'))?.values.cantidad_base;
  const matchingFields: [VerifiedDraftField, string | undefined][] = matched ? [
    ['cantidad_base', matched.cantidad_base], ['cantidadPorcion', matchedServing],
    ...LABEL_NUTRIENTS.map(([key]): [VerifiedDraftField, string | undefined] => [key, matched[key]]),
  ] : [];
  const canCompleteFromLabel = Boolean(matched && (!draft.unidad || draft.unidad === matched.unidad) &&
    matchingFields.some(([key, value]) => value !== undefined && !draft[key]) &&
    matchingFields.every(([key, value]) => value === undefined || !draft[key] || Number(String(draft[key]).replace(',', '.')) === Number(value)));

  function completeFromPrintedLabel() {
    if (!matched || !canCompleteFromLabel) return;
    setDraft(previous => {
      const completed: LabelDraft = { ...previous, unidad: previous.unidad || matched.unidad || '' };
      for (const [key, value] of matchingFields) {
        if (value === undefined || previous[key]) continue;
        completed[key] = value;
      }
      return completed;
    });
    setReviewed(false);
    setPhotoStatus('Completamos los campos con la etiqueta verificada de este código de barras. Revísalos antes de guardar.');
  }
  function confirmServing(amount: number) {
    setColumns(previous => previous.map((column, index) => index === selectedColumn
      ? { label: `Por porción (${amount} ml)`, values: { ...column.values, unidad: 'ml', cantidad_base: String(amount) } }
      : column));
    changeDraft('cantidad_base', String(amount));
  }
  const missing = missingLabelFields(draft);
  const acceptedValues = selectedColumn === null ? acceptedAiReading?.values : acceptedAiReading?.columns?.[selectedColumn]?.values;
  const automaticallyAccepted = Boolean(acceptedValues && draft.cucharasPorcion === undefined && draft.unidad === acceptedValues.unidad &&
    draft.cantidadPorcion === acceptedAiReading?.serving?.cantidad_base && draft.cantidad_base === acceptedValues.cantidad_base &&
    LABEL_NUTRIENTS.every(([key]) => draft[key] === acceptedValues[key]));
  const canSave = (reviewed || automaticallyAccepted) && !reading && !checking && missing.length === 0 &&
    Boolean(normalizeFoodBarcode(code)) && draft.nombre.trim().length >= 2;
  const cameraButton = cameraOpen ? <button type="button" className="btn btn-ghost" onClick={closeCamera}>Cerrar cámara</button>
    : <button type="button" className="btn btn-ghost" disabled={checking || saving} onClick={() => void openCamera()}>
      {step.name === 'label' ? 'Escanear código de barras' : 'Activar cámara'}
    </button>;
  const video = <>
    <video ref={videoRef} hidden={!cameraOpen} onLoadedData={cameraReady} autoPlay muted playsInline aria-label="Vista de la cámara para escanear el código" />
    {cameraStatus && <p role="status">{cameraStatus === 'opening' ? 'Abriendo cámara…' : 'Enfoca el código de barras.'}</p>}
    {checking && <p role="status">{searchingExternal ? 'Consultando Open Food Facts…' : 'Consultando la ficha en el catálogo…'}</p>}
  </>;
  const barcodeInput = <label>Código de barras del empaque<input value={code} inputMode="numeric" maxLength={24} autoComplete="off"
    onChange={event => changeCode(event.target.value)} required readOnly={step.name === 'label' && Boolean(catalogDraft)} /></label>;

  return <section className="shared-food-capture" aria-label={onPersonalBarcode ? 'Escáner de código de barras' : 'Ficha de supermercado'}>
    <button className="food-selector-label-entry shared-food-back" type="button" disabled={saving || savingToLibrary} onClick={goBack}>
      {onPersonalBarcode ? 'Volver a Crear alimento' : step.name === 'label' && step.previousProduct ? 'Volver a la ficha' : 'Volver a Supermercado'}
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
      <h3 ref={stepHeading} tabIndex={-1}>Registrar tabla nutricional</h3>
      {catalogDraft && <p role="status">{catalogDraft.cantidad_base
        ? 'Cargamos los datos disponibles del catálogo. Compara las cifras con el envase.'
        : 'El catálogo identificó el producto. Fotografía la tabla para completar la porción y los nutrientes.'}</p>}
      <p>Encuadra la tabla completa, incluidos los encabezados y el tamaño de la porción. Usa buena luz y evita reflejos.</p>
      {aiLabelEnabled && <p>Con conexión, Google Gemini procesa la foto. Incluye solo la etiqueta y evita mostrar datos personales.</p>}
      {step.lookupFailed && <p role="status">Una fuente del catálogo no respondió. Puedes continuar con la etiqueta del empaque.</p>}
      <div className="shared-food-actions">
        <button type="button" className="btn btn-primary" disabled={saving || checking} onClick={() => { closeCamera(); photoInput.current?.click(); }}>{photo ? 'Tomar otra foto' : 'Tomar foto'}</button>
        <button type="button" className="btn btn-ghost" disabled={saving || checking} onClick={() => { closeCamera(); imageInput.current?.click(); }}>Elegir imagen</button>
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
        <fieldset disabled={reading || saving || checking}>
          <legend>Datos para revisar</legend>
          {barcodeInput}
          {(!normalizeFoodBarcode(code) || cameraOpen) && cameraButton}
          {!catalogDraft && normalizeFoodBarcode(code) && (
            <button type="button" className="btn btn-ghost" onClick={() => void identifyLabel(code)}>
              {checking ? 'Consultando código…' : 'Consultar datos del código'}
            </button>
          )}
          {video}
          <label>Nombre del producto<input value={draft.nombre} maxLength={120} required onChange={event => changeDraft('nombre', event.target.value)} /></label>
          <label>Marca<input value={draft.marca} maxLength={80} onChange={event => changeDraft('marca', event.target.value)} /></label>
          <label>Categoría<select value={draft.grupo} onChange={event => changeDraft('grupo', event.target.value as FoodGroup)}>
            <option value="Mis Alimentos">Sin clasificar</option>
            {FOOD_CATEGORIES.map(category => <option key={category}>{category}</option>)}
          </select></label>
          <div className="shared-food-grid">
            <label>Cantidad de referencia<input value={draft.cantidad_base} inputMode="decimal" required onChange={event => changeDraft('cantidad_base', event.target.value)} /></label>
            <label>Unidad<select required value={draft.unidad} onChange={event => changeDraft('unidad', event.target.value as LabelDraft['unidad'])}>
              <option value="" disabled>Elige la unidad</option>
              <option value="gr">Gramos</option><option value="ml">Mililitros</option>
            </select></label>
            {LABEL_NUTRIENTS.map(([key, label]) => <label key={key}>{label}<input value={draft[key]} inputMode="decimal" required onChange={event => changeDraft(key, event.target.value)} /></label>)}
          </div>
          <label>Tamaño de porción<input value={draft.cantidadPorcion ?? ''} inputMode="decimal" required aria-describedby="shared-food-serving-help"
            onChange={event => changeDraft('cantidadPorcion', event.target.value)} /></label>
          <p id="shared-food-serving-help">Indica la porción del envase en la unidad seleccionada. Las calorías y los macros corresponden a la cantidad de referencia.</p>
          {canCompleteFromLabel && <button type="button" className="btn btn-ghost" onClick={completeFromPrintedLabel}>Completar con la etiqueta verificada</button>}
          {!canCompleteFromLabel && suggestedAmount && !draft.cantidad_base && draft.unidad === 'ml' && (
            <div className="shared-food-actions">
              {servingSuggestion?.servingDetail && <img className="shared-food-serving-detail" src={servingSuggestion.servingDetail} alt="Detalle de la porción impresa" />}
              <p>Porción estimada por las cifras de ambas columnas. Compárala con la medida impresa antes de confirmarla.</p>
              <button type="button" className="btn btn-ghost" onClick={() => confirmServing(suggestedAmount)}>
                Confirmar {suggestedAmount} ml de la etiqueta
              </button>
            </div>
          )}
          {!columns.length && draft.cucharasPorcion && draft.unidad === 'gr' && reviewedGrams > 0 && (
            <p>{formatFoodScoopPortion(reviewedGrams, draft.cucharasPorcion)}</p>
          )}
          {missing.length > 0 && <p role="status">Por completar: {missing.join(', ')}.</p>}
          {!automaticallyAccepted && <label className="shared-food-confirm"><input type="checkbox" required checked={reviewed} disabled={columns.length > 0 && selectedColumn === null}
            onChange={event => setReviewed(event.target.checked)} />Revisé los valores y la porción de la etiqueta.</label>}
        </fieldset>
        <div className="shared-food-actions shared-food-result-actions">
          {sharedCatalog && <button type="submit" className="btn btn-primary" disabled={!photo || !canSave || saving || savingToLibrary}>
            {saving ? 'Guardando…' : 'Guardar ficha compartida'}
          </button>}
          <button type="button" className="btn btn-ghost" disabled={!canSave || saving || savingToLibrary} onClick={() => void saveReviewedToLibrary()}>
            {savingToLibrary ? 'Guardando…' : 'Guardar en mi biblioteca'}
          </button>
        </div>
      </form>
    </>}

    {step.name === 'incomplete' && <BarcodeFoodPreview code={code} identity={step.identity} headingRef={stepHeading}
      onComplete={() => editResult(step)} />}
    {step.name === 'product' && <div className="shared-food-result">
      <h3 ref={stepHeading} tabIndex={-1}>{step.food.nombre}</h3>
      <p role="status">{step.published ? 'Ficha guardada. Otros entrenadores ya pueden encontrarla.'
        : step.alreadyShared ? 'Ya existe una ficha compartida para este código.' : step.food.fuente}</p>
      {step.food.cucharasPorcion && step.food.cantidadPorcion === step.food.cantidadBase
        ? <p>{formatFoodScoopPortion(step.food.cantidadBase, step.food.cucharasPorcion)}</p>
        : unitServing && !serving
          ? <p>Porción del envase · {unitServing}</p>
          : <p>Por {step.food.cantidadBase} {unit}{step.food.cantidadPorcion === step.food.cantidadBase ? ' · 1 porción' : ''}</p>}
      <p>{step.food.caloriasBase} kcal · P {step.food.proteinaBase} g · C {step.food.carbohidratosBase} g · G {step.food.grasaBase} g</p>
      {serving && <div className="shared-food-serving">
        <p>{step.food.cucharasPorcion
          ? formatFoodScoopPortion(step.food.cantidadPorcion!, step.food.cucharasPorcion)
          : unitServing ? `Porción del envase · ${unitServing}` : `Porción del envase (${step.food.cantidadPorcion} ${unit})`}</p>
        <p>{serving.calorias} kcal · P {serving.proteina} g · C {serving.carbohidratos} g · G {serving.grasa} g</p>
      </div>}
      {!hasPortion && <p>Porción del envase pendiente.</p>}
      <div className="shared-food-actions shared-food-result-actions">
        <button className="btn btn-primary" type="button" disabled={savingToLibrary} onClick={() => onSelect(step.food)}>Usar producto</button>
        {hasPortion && <button className="btn btn-ghost" type="button" disabled={savingToLibrary} onClick={() => void onSave(step.food)}>
          {savingToLibrary ? 'Guardando…' : 'Guardar en mi biblioteca'}
        </button>}
        <button className="btn btn-ghost" type="button" disabled={savingToLibrary} onClick={() => editResult(step)}>
          {hasPortion ? 'Fotografiar tabla nutricional' : 'Completar porción'}
        </button>
      </div>
    </div>}
    {error && <p className="shared-food-error" role="alert">{error}</p>}
  </section>;
}
