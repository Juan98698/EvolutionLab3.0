import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { FOOD_CATEGORIES, type FoodItem, type FoodGroup, type MealFoodItem } from '../../types/nutrition.types';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { useModalA11y } from '../../hooks/useModalA11y';
import { normalizeFoodBarcode } from '../../lib/foodBarcode';
import { findFoodByBarcode, hasBarcodeNutrition, mergeSupermarketFoods, searchPackagedFoods, searchSharedFoods } from '../../lib/sharedFoodCatalog';
import type { BarcodeFoodLookup } from '../../lib/openFoodFacts';
import { formatFoodScoopPortion } from '../../lib/foodScoopPortion';
import { convertFoodAmount, formatFoodUnitServing, getFoodGramsPerUnit, withVerifiedFoodUnits, type FoodMeasurement } from '../../lib/foodUnitPortion';
import { BarcodeFoodPreview } from './BarcodeFoodPreview';
import { FoodCatalogReportForm } from './FoodCatalogReportForm';
import { getFoodCatalogReviewReason } from '../../lib/foodCatalogQuality';
import { isFoodLabelPhoto, LABEL_NUTRIENTS, readLabelQuantity } from '../../lib/nutritionLabel';
import { searchCorrectedFoods, withFoodCatalogCorrection } from '../../lib/foodCatalogCorrections';
import { useFoodCatalogCorrections } from '../../hooks/useFoodCatalogCorrections';
import './NutritionEditing.css';
import {
  calculatePortionMacros,
  searchOpenFoodFacts,
  validateAndSanitizeFood,
  saveCustomFood,
  getCustomFoods,
  deleteCustomFood,
  normalizeFoodSearchText,
} from '../../lib/nutritionEngine';

interface FoodSelectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  mealName: string;
  onAddFood: (foodItem: MealFoodItem) => void;
  sharedCatalog?: boolean;
  personalOwnerId?: string;
}

const SharedFoodCapture = lazyWithRetry(() => import('./SharedFoodCapture'));
const aiLabelEnabled = import.meta.env.VITE_NUTRITION_LABEL_AI === 'true';
type CustomFoodSource = Pick<FoodItem, 'codigoBarras' | 'marca' | 'unidad' | 'cantidadPorcion' | 'cucharasPorcion' | 'fuente'>;

function isPersonalFood(food: FoodItem) {
  return food.esPersonalizado || food.grupo === 'Mis Alimentos' || food.subgrupo?.startsWith('Personalizados');
}

export const FoodSelectorModal: React.FC<FoodSelectorModalProps> = ({
  isOpen,
  onClose,
  mealName,
  onAddFood,
  sharedCatalog = false,
  personalOwnerId,
}) => {
  const dialogRef = useModalA11y({ isOpen, onClose, preventScroll: true });
  const [activeSourceTab, setActiveSourceTab] = useState<'base' | 'openfoodfacts' | 'custom'>('base');
  const [baseCatalog, setBaseCatalog] = useState<FoodItem[]>([]);
  const [customCatalog, setCustomCatalog] = useState<FoodItem[]>([]);
  const [loadingBase, setLoadingBase] = useState<boolean>(false);
  const corrections = useFoodCatalogCorrections(isOpen && sharedCatalog);
  const correctFood = useCallback((food: FoodItem) => withFoodCatalogCorrection(food, corrections, personalOwnerId),
    [corrections, personalOwnerId]);
  const personalFoods = useMemo(() => customCatalog.map(correctFood), [customCatalog, correctFood]);

  // Filtros
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedGroup, setSelectedGroup] = useState<string>('Todos');

  // Open Food Facts
  const [offQuery, setOffQuery] = useState<string>('');
  const [remoteResults, setOffResults] = useState<FoodItem[]>([]);
  const [searchingOff, setSearchingOff] = useState<boolean>(false);
  const [hasSearchedOff, setHasSearchedOff] = useState<boolean>(false);
  const [offSearchFailed, setOffSearchFailed] = useState(false);
  const [offIdentity, setOffIdentity] = useState<BarcodeFoodLookup | null>(null);
  const [captureMode, setCaptureMode] = useState<'barcode' | 'label' | null>(null);
  const showSharedCapture = captureMode !== null;
  const offResults = useMemo(() => {
    const results = remoteResults.map(correctFood);
    const matched = hasSearchedOff && !searchingOff && !normalizeFoodBarcode(offQuery)
      ? searchCorrectedFoods(offQuery, corrections) : [];
    return matched.length ? mergeSupermarketFoods(matched, results) : results;
  }, [correctFood, corrections, hasSearchedOff, offQuery, remoteResults, searchingOff]);

  // Formulario de alimento personalizado
  const [customNombre, setCustomNombre] = useState<string>('');
  const [customGrupo, setCustomGrupo] = useState<FoodGroup>('Mis Alimentos');
  const [customCantidadBase, setCustomCantidadBase] = useState<number | ''>(100);
  const [customUnidad, setCustomUnidad] = useState<string>('gr');
  const [customCalorias, setCustomCalorias] = useState<number | ''>('');
  const [customProteina, setCustomProteina] = useState<number | ''>('');
  const [customCarbos, setCustomCarbos] = useState<number | ''>('');
  const [customGrasa, setCustomGrasa] = useState<number | ''>('');
  const [customWarning, setCustomWarning] = useState<string | null>(null);
  const [customError, setCustomError] = useState<string | null>(null);
  const [savingCustom, setSavingCustom] = useState(false);
  const [customSourceFood, setCustomSourceFood] = useState<CustomFoodSource | null>(null);
  const [customPrepared, setCustomPrepared] = useState(false);
  const hasCapturedLabel = Boolean(customSourceFood?.codigoBarras ||
    customSourceFood?.fuente === 'Gemini' || customSourceFood?.fuente === 'Gemini 4 Hydrogen');
  const [customCaptureNotice, setCustomCaptureNotice] = useState('');
  const [readingCustomLabel, setReadingCustomLabel] = useState(false);
  const customPhotoInput = useRef<HTMLInputElement>(null);
  const customImageInput = useRef<HTMLInputElement>(null);
  const customLabelRequest = useRef<AbortController | null>(null);
  const [libraryNotice, setLibraryNotice] = useState('');
  const [libraryError, setLibraryError] = useState('');
  const [reportingFood, setReportingFood] = useState<FoodItem | null>(null);
  const [reportNotice, setReportNotice] = useState('');
  const reportButton = useRef<HTMLButtonElement>(null);

  // Alimento seleccionado para agregar con su porción
  const [selectedFood, setSelectedFood] = useState<FoodItem | null>(null);
  const reviewReason = selectedFood && getFoodCatalogReviewReason(selectedFood);
  const [portionAmount, setPortionAmount] = useState<number>(100);
  const [portionMeasure, setPortionMeasure] = useState<FoodMeasurement>('gr');
  const gramsPerUnit = selectedFood && getFoodGramsPerUnit(selectedFood);
  const byUnit = Boolean(gramsPerUnit && portionMeasure === 'u');
  const suggestedPortion = selectedFood?.cantidadPorcion;
  const scoopLabel = selectedFood?.cucharasPorcion && suggestedPortion
    ? formatFoodScoopPortion(suggestedPortion, selectedFood.cucharasPorcion) : undefined;

  useEffect(() => {
    if (!isOpen) {
      setCaptureMode(null);
      setLibraryNotice('');
      setLibraryError('');
      setReportingFood(null);
      setReportNotice('');
    }
  }, [isOpen]);

  useEffect(() => () => customLabelRequest.current?.abort(), [isOpen, activeSourceTab]);

  // Carga diferida (Dynamic import) del catálogo base para no inflar el bundle inicial
  useEffect(() => {
    if (isOpen && baseCatalog.length === 0) {
      setLoadingBase(true);
      import('../../data/foodCatalog')
        .then((mod) => {
          setBaseCatalog([...mod.BASE_FOOD_CATALOG, ...mod.PENDING_FOOD_CATALOG]);
        })
        .catch((err) => {
          console.error('Error al cargar catálogo de alimentos:', err);
        })
        .finally(() => {
          setLoadingBase(false);
        });

      // Cargar alimentos personalizados (IndexedDB local + Supabase en la nube)
      getCustomFoods().then((customs) => {
        setCustomCatalog(customs);
      });
    }
  }, [isOpen, baseCatalog.length]);

  // Al seleccionar un alimento, inicializar la cantidad con su porción base
  const handleSelectFood = useCallback((food: FoodItem) => {
    const selected = withVerifiedFoodUnits(correctFood(food));
    const supportsUnits = Boolean(getFoodGramsPerUnit(selected));
    setSelectedFood(selected);
    setReportNotice('');
    setPortionMeasure(supportsUnits ? 'u' : 'gr');
    const useSuggestedPortion = selected.cucharasPorcion || selected.correccionCatalogoVersion
      || (selected.subgrupo === 'Aceites' && selected.unidad === 'ml');
    setPortionAmount(supportsUnits ? 1 : (useSuggestedPortion && selected.cantidadPorcion) || selected.cantidadBase || 100);
  }, [correctFood]);

  useEffect(() => {
    if (selectedFood && correctFood(selectedFood) !== selectedFood) handleSelectFood(selectedFood);
  }, [correctFood, handleSelectFood, selectedFood]);

  const handleChangePortionMeasure = (measure: FoodMeasurement) => {
    if (!gramsPerUnit || measure === portionMeasure) return;
    setPortionAmount(amount => convertFoodAmount(amount, measure, gramsPerUnit));
    setPortionMeasure(measure);
  };

  // Preview de macros en tiempo real según la porción ingresada
  const portionPreview = useMemo(() => {
    if (!selectedFood) return { calorias: 0, proteina: 0, carbohidratos: 0, grasa: 0 };
    return calculatePortionMacros(selectedFood, byUnit && gramsPerUnit ? portionAmount * gramsPerUnit : portionAmount);
  }, [selectedFood, portionAmount, byUnit, gramsPerUnit]);

  // Lista combinada de catálogo base + personalizados locales
  const combinedCatalog = useMemo(() => {
    return [...personalFoods, ...baseCatalog.map(correctFood)];
  }, [personalFoods, baseCatalog, correctFood]);

  // Categorías y grupos disponibles calculados dinámicamente con sus conteos
  const availableCategories = useMemo(() => {
    const counts: Record<string, number> = {};
    let customCount = 0;

    combinedCatalog.forEach((f) => {
      if (isPersonalFood(f)) customCount++;
      const categories = new Set([f.grupo, f.subgrupo]);
      for (const key of categories) {
        if (key && key !== 'Mis Alimentos' && !key.startsWith('Personalizados')) counts[key] = (counts[key] || 0) + 1;
      }
    });

    const list: { id: string; label: string; count: number; isCustom?: boolean }[] = [
      { id: 'Todos', label: 'Todos', count: combinedCatalog.length },
      { id: 'Mis Alimentos', label: '⭐ Mis Alimentos', count: customCount, isCustom: true },
    ];

    const subgrupoKeys = Object.keys(counts).sort((a, b) => {
      if (a === 'Base ICBF / USDA') return 1;
      if (b === 'Base ICBF / USDA') return -1;
      return a.localeCompare(b, 'es', { sensitivity: 'base' });
    });

    subgrupoKeys.forEach((sg) => {
      list.push({
        id: sg,
        label: sg,
        count: counts[sg],
      });
    });

    return list;
  }, [combinedCatalog]);

  // Filtrado reactivo del catálogo base
  const filteredBaseFoods = useMemo(() => {
    let result = combinedCatalog;

    if (selectedGroup !== 'Todos') {
      if (selectedGroup === 'Mis Alimentos' || selectedGroup === 'Personalizados') {
        result = result.filter(isPersonalFood);
      } else {
        result = result.filter(
          (f) => f.subgrupo === selectedGroup || f.grupo === selectedGroup
        );
      }
    }

    if (searchQuery.trim()) {
      const barcode = normalizeFoodBarcode(searchQuery);
      const tokens = normalizeFoodSearchText(searchQuery).split(/\s+/).filter(Boolean);
      result = result.filter((f) => {
        if (barcode && normalizeFoodBarcode(f.codigoBarras ?? '') === barcode) return true;
        const normNombre = normalizeFoodSearchText(f.nombre);
        const normSubgrupo = normalizeFoodSearchText(f.subgrupo || '');
        const normMarca = normalizeFoodSearchText(f.marca || '');
        const normGrupo = normalizeFoodSearchText(f.grupo || '');

        return tokens.every(
          (token) =>
            normNombre.includes(token) ||
            normSubgrupo.includes(token) ||
            normMarca.includes(token) ||
            normGrupo.includes(token)
        );
      });
    }

    return result.slice(0, 150); // Límite generoso para ver grupos completos
  }, [combinedCatalog, selectedGroup, searchQuery]);

  // Búsqueda en Open Food Facts / Supermercado
  const offDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeSearchIdRef = useRef<number>(0);

  const updateOffQuery = (query: string) => {
    activeSearchIdRef.current++;
    setLibraryError('');
    setOffQuery(query);
    setSearchingOff(false);
    setHasSearchedOff(false);
    setOffSearchFailed(false);
    setOffResults([]);
    setOffIdentity(null);
    setSelectedFood(null);
  };

  const handleSearchOff = useCallback(async (queryOverride?: string) => {
    const term = (queryOverride !== undefined ? queryOverride : offQuery).trim();
    if (term.length < 2) return;

    if (offDebounceRef.current) {
      clearTimeout(offDebounceRef.current);
      offDebounceRef.current = null;
    }

    const currentSearchId = ++activeSearchIdRef.current;
    setSearchingOff(true);
    setHasSearchedOff(true);
    setOffSearchFailed(false);
    try {
      let items: FoodItem[];
      let failed = false;
      let identity: BarcodeFoodLookup | null = null;
      if (normalizeFoodBarcode(term)) {
        const match = await findFoodByBarcode(term, personalFoods, sharedCatalog);
        items = match.food ? [match.food] : [];
        failed = match.lookupFailed;
        identity = match.identity;
      } else {
        const [official, shared] = await Promise.allSettled([searchOpenFoodFacts(term), sharedCatalog ? searchSharedFoods(term) : []]);
        const packaged = searchPackagedFoods(term);
        items = mergeSupermarketFoods(official.status === 'fulfilled' ? official.value : [],
          [...packaged, ...(shared.status === 'fulfilled' ? shared.value : [])]);
        failed = official.status === 'rejected';
      }
      // Evitar condiciones de carrera: si mientras se esperaba respuesta se lanzó otra búsqueda, descartar
      if (currentSearchId === activeSearchIdRef.current) {
        setOffResults(items);
        setOffIdentity(identity);
        setOffSearchFailed(failed && !items.length);
      }
    } catch {
      if (currentSearchId === activeSearchIdRef.current) {
        setOffResults([]);
        setOffIdentity(null);
        setOffSearchFailed(true);
      }
    } finally {
      if (currentSearchId === activeSearchIdRef.current) {
        setSearchingOff(false);
      }
    }
  }, [offQuery, sharedCatalog, personalFoods]);

  // Debounce automático al escribir (requiere mínimo 3 caracteres para no disparar búsquedas de 2 letras como "To")
  useEffect(() => {
    if (!isOpen || activeSourceTab !== 'openfoodfacts' || showSharedCapture || hasSearchedOff) return;
    const term = offQuery.trim();
    if (term.length < 3) return;

    offDebounceRef.current = setTimeout(() => {
      handleSearchOff(term);
    }, 450);

    return () => {
      if (offDebounceRef.current) {
        clearTimeout(offDebounceRef.current);
      }
    };
  }, [offQuery, activeSourceTab, handleSearchOff, hasSearchedOff, isOpen, showSharedCapture]);

  const resetCustomForm = (food: FoodItem | null = null, name = '') => {
    setCustomSourceFood(food);
    setCustomNombre(food?.nombre ?? name);
    setCustomGrupo(food?.grupo ?? 'Mis Alimentos');
    setCustomCalorias(food?.caloriasBase ?? '');
    setCustomProteina(food?.proteinaBase ?? '');
    setCustomCarbos(food?.carbohidratosBase ?? '');
    setCustomGrasa(food?.grasaBase ?? '');
    setCustomCantidadBase(food?.cantidadBase ?? 100);
    setCustomUnidad(food?.unidad ?? 'gr');
    setCustomWarning(null);
    setCustomError(null);
    setCustomCaptureNotice('');
    setCustomPrepared(false);
  };

  function useCustomBarcode(code: string, { food, identity, lookupFailed }: Awaited<ReturnType<typeof findFoodByBarcode>>) {
    setCaptureMode(null);
    if (food) {
      resetCustomForm(correctFood({ ...food, codigoBarras: code }));
      setCustomCaptureNotice('Datos del producto cargados desde el catálogo.');
      return;
    }
    const previousCode = normalizeFoodBarcode(customSourceFood?.codigoBarras ?? '');
    const sameProduct = !previousCode || previousCode === code;
    resetCustomForm(null, identity?.nombre || (sameProduct ? customNombre : ''));
    const unit = identity?.unidad;
    const nutrition = identity?.nutrition;
    const base = unit && readLabelQuantity(nutrition?.cantidad_base ?? '');
    const value = (text?: string) => text && /^\d+(?:[.,]\d+)?$/.test(text) ? Number(text.replace(',', '.')) : '';
    setCustomCantidadBase(base || '');
    setCustomUnidad(unit ?? '');
    setCustomGrupo(unit === 'ml' ? 'Bebidas y Varios' : 'Mis Alimentos');
    setCustomCalorias(base ? value(nutrition?.calorias) : '');
    setCustomProteina(base ? value(nutrition?.proteina) : '');
    setCustomCarbos(base ? value(nutrition?.carbohidratos) : '');
    setCustomGrasa(base ? value(nutrition?.grasa) : '');
    setCustomSourceFood({ codigoBarras: code, marca: identity?.marca, unidad: unit ?? '',
      cantidadPorcion: identity?.cantidadPorcion, fuente: 'Código de barras' });
    setCustomCaptureNotice(identity ? 'Producto identificado. Puedes completar los datos con una foto de la tabla.'
      : lookupFailed ? 'El catálogo no respondió. Puedes cargar la etiqueta con el código ya registrado.'
        : 'El código aún no tiene una ficha en el catálogo. Puedes cargar la etiqueta.');
  }

  async function readCustomLabel(event: React.ChangeEvent<HTMLInputElement>) {
    const photo = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!photo) return;
    if (!isFoodLabelPhoto(photo)) {
      setCustomError('Elige una imagen de hasta 20 MB en JPG, PNG, WebP, BMP, AVIF o HEIC.');
      return;
    }
    if (!navigator.onLine) {
      setCustomError('Conéctate a internet para leer la tabla con Gemini.');
      return;
    }
    customLabelRequest.current?.abort();
    const controller = new AbortController();
    customLabelRequest.current = controller;
    setReadingCustomLabel(true);
    setCustomWarning(null);
    setCustomError(null);
    setCustomCaptureNotice('');
    try {
      const { readFoodLabelWithAi } = await import('../../lib/foodLabelAi');
      const result = await readFoodLabelWithAi(photo, controller.signal, 'personal');
      if (controller.signal.aborted) return;
      if (!result) {
        setCustomError('Gemini no está disponible para esta foto. Encuadra solo la tabla nutricional y vuelve a intentar, o ingresa sus datos.');
        return;
      }
      const reading = result.reading;
      if (!reading) {
        setCustomError('Gemini no pudo leer la tabla. Puedes ingresar los datos legibles de la etiqueta.');
        return;
      }
      const { values, identity, serving, scoops, prepared } = reading;
      const code = customSourceFood?.codigoBarras;
      const name = code ? customNombre || identity?.name : identity?.name || customNombre;
      const brand = code ? customSourceFood?.marca || identity?.brand : identity?.brand;
      const number = (value?: string) => value === undefined ? '' : Number(value);
      const base = readLabelQuantity(values.cantidad_base ?? '');
      setCustomPrepared(Boolean(prepared));
      setCustomNombre(name ?? '');
      if (base && values.unidad) {
        setCustomCantidadBase(base);
        setCustomUnidad(values.unidad);
        setCustomGrupo(previous => previous === 'Mis Alimentos' && values.unidad === 'ml' ? 'Bebidas y Varios' : previous);
        setCustomCalorias(number(values.calorias));
        setCustomProteina(number(values.proteina));
        setCustomCarbos(number(values.carbohidratos));
        setCustomGrasa(number(values.grasa));
      } else if (!code || prepared) {
        setCustomCantidadBase('');
        setCustomUnidad('');
        setCustomCalorias('');
        setCustomProteina('');
        setCustomCarbos('');
        setCustomGrasa('');
      }
      const servingAmount = serving?.unidad === values.unidad ? readLabelQuantity(serving?.cantidad_base ?? '') : undefined;
      setCustomSourceFood({ codigoBarras: prepared ? undefined : code, marca: brand, unidad: values.unidad ?? '', cantidadPorcion: servingAmount,
        cucharasPorcion: servingAmount ? scoops : undefined, fuente: 'Gemini' });
      const missing = [
        ...(!name?.trim() ? ['nombre del alimento'] : []),
        ...(!base || !values.unidad ? ['cantidad base y unidad'] : []),
        ...LABEL_NUTRIENTS.filter(([key]) => values[key] === undefined).map(([, name]) => name.split(' (')[0].toLowerCase()),
      ];
      setCustomCaptureNotice(missing.length ? `Completa los datos que faltan en la lectura: ${missing.join(', ')}.`
        : 'Datos de la etiqueta cargados con Gemini.');
    } catch {
      if (!controller.signal.aborted) setCustomError('No se pudo procesar la imagen con Gemini. Puedes ingresar los datos de la etiqueta.');
    } finally {
      if (customLabelRequest.current === controller) setReadingCustomLabel(false);
    }
  }

  const barcodeQuery = normalizeFoodBarcode(offQuery);
  const recognizedFood = offResults.find(food => food.id === selectedFood?.id)
    ?? (barcodeQuery ? offResults.find(food => normalizeFoodBarcode(food.codigoBarras ?? '') === barcodeQuery) : undefined);
  const partialBarcode = !searchingOff && barcodeQuery && !offResults.length ? offIdentity : null;
  const needsServing = sharedCatalog && barcodeQuery && recognizedFood && !hasBarcodeNutrition(recognizedFood);

  const registerFromLabel = () => {
    setLibraryError('');
    setSelectedFood(null);
    if (sharedCatalog && barcodeQuery && (!recognizedFood || needsServing)) {
      setCaptureMode('label');
      return;
    }
    resetCustomForm(recognizedFood ?? null, barcodeQuery ? '' : offQuery.trim());
    setActiveSourceTab('custom');
  };

  function findInLibrary(food: Pick<FoodItem, 'codigoBarras'>) {
    const barcode = normalizeFoodBarcode(food.codigoBarras ?? '');
    return barcode ? personalFoods.find(item => normalizeFoodBarcode(item.codigoBarras ?? '') === barcode) : undefined;
  }

  function openLibraryFood(food: FoodItem, notice: string) {
    handleSelectFood(food);
    setSearchQuery(food.nombre);
    setSelectedGroup('Mis Alimentos');
    setCaptureMode(null);
    setLibraryNotice(notice);
    setActiveSourceTab('base');
  }

  async function saveToLibrary(food: FoodItem) {
    const saved = await saveCustomFood(food);
    setCustomCatalog(prev => [saved, ...prev.filter(item => item.id !== saved.id)]);
    openLibraryFood(saved, 'Alimento guardado en Mis Alimentos.');
  }

  async function saveRecognizedFood(food: FoodItem, update = false) {
    if (savingCustom) return;
    setLibraryError('');
    const existing = findInLibrary(food);
    if (existing && !update) {
      openLibraryFood(existing, 'Este alimento ya está en Mis Alimentos.');
      return;
    }
    setSavingCustom(true);
    try {
      await saveToLibrary({ ...food, id: existing?.id ?? crypto.randomUUID(), esPersonalizado: true });
    } catch {
      setLibraryError('No se pudo guardar el alimento. Inténtalo de nuevo.');
    } finally {
      setSavingCustom(false);
    }
  }

  // Guardar alimento personalizado
  const handleSaveCustomFood = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingCustom || readingCustomLabel) return;
    if (!customUnidad || !customCantidadBase || !Number.isFinite(customCantidadBase) || customCantidadBase <= 0) {
      setCustomError('Indica la cantidad base y su unidad de medida.');
      return;
    }
    if (hasCapturedLabel && customCalorias === '') {
      setCustomError('Ingresa las calorías impresas en la etiqueta.');
      return;
    }
    if ([customProteina, customCarbos, customGrasa].some(value => value === '' || !Number.isFinite(value) || value < 0)
      || (customCalorias !== '' && (!Number.isFinite(customCalorias) || customCalorias < 0))) {
      setCustomError('Ingresa la proteína, los carbohidratos y la grasa de la etiqueta. Usa 0 cuando la etiqueta indique cero.');
      return;
    }
    const { valid, food, warning, error } = validateAndSanitizeFood({
      id: (customSourceFood && findInLibrary(customSourceFood)?.id) || crypto.randomUUID(),
      nombre: customPrepared && customNombre.trim() && !/\(preparado\)\s*$/i.test(customNombre)
        ? `${customNombre.trim()} (preparado)` : customNombre,
      grupo: customGrupo,
      cantidadBase: customCantidadBase,
      unidad: customUnidad,
      caloriasBase: customCalorias === '' ? undefined : customCalorias,
      proteinaBase: Number(customProteina) || 0,
      carbohidratosBase: Number(customCarbos) || 0,
      grasaBase: Number(customGrasa) || 0,
      esPersonalizado: true,
      fuente: customSourceFood?.fuente ?? 'Personalizado',
      marca: customSourceFood?.marca,
      codigoBarras: customSourceFood?.codigoBarras,
      cantidadPorcion: customSourceFood?.unidad === customUnidad ? customSourceFood.cantidadPorcion : undefined,
      cucharasPorcion: customSourceFood?.unidad === customUnidad ? customSourceFood.cucharasPorcion : undefined,
    }, hasCapturedLabel);

    if (!valid || !food) {
      setCustomError(error || 'Completa los campos del alimento.');
      return;
    }

    if (warning && !customWarning) {
      setCustomWarning(warning);
      return;
    }

    setSavingCustom(true);
    try {
      await saveToLibrary(food);
      resetCustomForm();
    } catch {
      setCustomError('No se pudo guardar el alimento. Inténtalo de nuevo.');
    } finally {
      setSavingCustom(false);
    }
  };

  // Eliminar alimento personalizado
  const handleDeleteCustomFood = async (foodId: string | number, foodName: string) => {
    if (!window.confirm(`¿Eliminar «${foodName}» de tu catálogo de alimentos personalizados?`)) {
      return;
    }
    await deleteCustomFood(foodId);
    setCustomCatalog((prev) => prev.filter((f) => f.id !== foodId));
    if (selectedFood?.id === foodId) {
      setSelectedFood(null);
    }
  };

  // Confirmar y agregar al plan
  const handleConfirmAdd = () => {
    if (!selectedFood || reviewReason || portionAmount <= 0) return;
    if (correctFood(selectedFood) !== selectedFood) {
      handleSelectFood(selectedFood);
      return;
    }

    const item: MealFoodItem = {
      id: 'item_' + Math.random().toString(36).substring(2, 9),
      foodId: selectedFood.id,
      nombre: selectedFood.nombre,
      grupo: selectedFood.grupo,
      subgrupo: selectedFood.subgrupo,
      cantidad: portionAmount,
      cantidadBase: byUnit && gramsPerUnit ? selectedFood.cantidadBase / gramsPerUnit : selectedFood.cantidadBase,
      unidad: byUnit ? 'u' : selectedFood.unidad,
      ...(gramsPerUnit && { gramosPorUnidad: gramsPerUnit }),
      calorias: portionPreview.calorias,
      proteina: portionPreview.proteina,
      carbohidratos: portionPreview.carbohidratos,
      grasa: portionPreview.grasa,
      caloriasBase: selectedFood.caloriasBase,
      proteinaBase: selectedFood.proteinaBase,
      carbohidratosBase: selectedFood.carbohidratosBase,
      grasaBase: selectedFood.grasaBase,
    };

    onAddFood(item);
    setSelectedFood(null);
    onClose();
  };

  function closeReport(message = '') {
    setReportingFood(null);
    setReportNotice(message);
    requestAnimationFrame(() => reportButton.current?.focus());
  }

  if (!isOpen) return null;

  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- backdrop de modal
    <div
      className="nutrition-modal-backdrop"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="food-selector-modal-window" ref={dialogRef} role="dialog" aria-modal="true" aria-label={`Agregar alimento a ${mealName}`} tabIndex={-1}>
        {/* CABECERA */}
        <div
          style={{
            padding: '14px 16px',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            background: 'rgba(145, 182, 161, 0.03)',
          }}
        >
          <div>
            <span style={{ fontSize: '12px', color: '#91b6a1', letterSpacing: '0', fontWeight: 700, textTransform: 'none' }}>
              AGREGAR ALIMENTO A:
            </span>
            <h3 style={{ margin: '2px 0 0', fontSize: '15px', fontFamily: "'Inter', sans-serif", color: '#fff' }}>
              {mealName}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#a4b0a8',
              fontSize: '22px',
              cursor: 'pointer',
              lineHeight: 1,
              padding: '4px',
            }}
            title="Cerrar buscador"
          >
            ✕
          </button>
        </div>

        {/* SELECTOR DE PESTAÑAS DE FUENTE RESPONSIVO */}
        {!reportingFood && <div
          style={{
            display: 'flex',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
            background: 'rgba(0, 0, 0, 0.2)',
          }}
        >
          <button
            type="button"
            onClick={() => { setCaptureMode(null); setActiveSourceTab('base'); }}
            style={{
              flex: 1,
              padding: '10px 8px',
              background: activeSourceTab === 'base' ? 'rgba(145, 182, 161, 0.1)' : 'transparent',
              border: 'none',
              borderBottom: activeSourceTab === 'base' ? '2px solid #91b6a1' : '2px solid transparent',
              color: activeSourceTab === 'base' ? '#91b6a1' : '#a4b0a8',
              fontSize: '12px',
              fontWeight: 700,
              fontFamily: "'Inter', sans-serif",
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            🏛️ Catálogo ({combinedCatalog.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSourceTab('openfoodfacts')}
            style={{
              flex: 1,
              padding: '10px 8px',
              background: activeSourceTab === 'openfoodfacts' ? 'rgba(145, 182, 161, 0.1)' : 'transparent',
              border: 'none',
              borderBottom: activeSourceTab === 'openfoodfacts' ? '2px solid #91b6a1' : '2px solid transparent',
              color: activeSourceTab === 'openfoodfacts' ? '#91b6a1' : '#a4b0a8',
              fontSize: '12px',
              fontWeight: 700,
              fontFamily: "'Inter', sans-serif",
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            🌐 Supermercado
          </button>
          <button
            type="button"
            onClick={() => { setCaptureMode(null); setActiveSourceTab('custom'); }}
            style={{
              flex: 1,
              padding: '10px 8px',
              background: activeSourceTab === 'custom' ? 'rgba(145, 182, 161, 0.1)' : 'transparent',
              border: 'none',
              borderBottom: activeSourceTab === 'custom' ? '2px solid #91b6a1' : '2px solid transparent',
              color: activeSourceTab === 'custom' ? '#91b6a1' : '#a4b0a8',
              fontSize: '12px',
              fontWeight: 700,
              fontFamily: "'Inter', sans-serif",
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            ✍️ Crear
          </button>
        </div>}

        {/* CUERPO PRINCIPAL */}
        <div className="food-selector-scroll" style={{ flex: 1, overflowY: 'auto', padding: '16px 20px', minHeight: 0 }}>
          {reportingFood ? <FoodCatalogReportForm food={reportingFood} onBack={closeReport} onSent={closeReport} /> : <>
          {activeSourceTab === 'base' && libraryNotice && <p className="food-selector-library-status" role="status">{libraryNotice}</p>}
          {activeSourceTab === 'openfoodfacts' && libraryError && <p className="food-selector-library-status food-selector-form-error" role="alert">{libraryError}</p>}
          {/* PESTAÑA 1: CATÁLOGO BASE */}
          {activeSourceTab === 'base' && (
            <div>
              {/* Buscador de texto y selector rápido de grupo */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '12px' }}>
                <div className="food-selector-search-row" style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    aria-label="Buscar por nombre, marca o código de barras"
                    placeholder="Buscar alimento por nombre, marca o código"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="food-selector-search-input"
                    style={{
                      flex: '1 1 auto',
                      minWidth: '180px',
                      height: '42px',
                      boxSizing: 'border-box',
                      background: 'rgba(0, 0, 0, 0.4)',
                      border: '1px solid rgba(255, 255, 255, 0.15)',
                      borderRadius: '8px',
                      color: '#ffffff',
                      padding: '0 14px',
                      fontSize: '13px',
                      outline: 'none',
                    }}
                  />
                  {/* Selector desplegable directo de grupos */}
                  <select
                    value={selectedGroup}
                    onChange={(e) => setSelectedGroup(e.target.value)}
                    title="Filtrar por categoría o grupo de alimentos"
                    className="food-selector-search-select"
                    style={{
                      flex: '0 0 auto',
                      maxWidth: '100%',
                      background: '#121829',
                      border: '1px solid rgba(145, 182, 161, 0.35)',
                      borderRadius: '8px',
                      color: '#91b6a1',
                      padding: '10px 12px',
                      fontSize: '12px',
                      fontWeight: 600,
                      outline: 'none',
                      cursor: 'pointer',
                    }}
                  >
                    {availableCategories.map((c) => (
                      <option key={c.id} value={c.id} style={{ background: '#1a211e', color: '#ffffff' }}>
                        {c.label} ({c.count})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Filtro activo / Limpiar filtro rápido */}
                {selectedGroup !== 'Todos' && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 2px' }}>
                    <span style={{ fontSize: '12px', color: '#a4b0a8' }}>
                      Grupo activo: <strong style={{ color: '#91b6a1' }}>{selectedGroup}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedGroup('Todos')}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: '#a4b0a8',
                        fontSize: '12px',
                        cursor: 'pointer',
                        textDecoration: 'underline',
                      }}
                    >
                      Mostrar todos los grupos
                    </button>
                  </div>
                )}
              </div>

              {/* Barra scrolleable con los 46 grupos oficiales + Mis Alimentos + Todos */}
              <div
                style={{
                  display: 'flex',
                  gap: '6px',
                  overflowX: 'auto',
                  paddingBottom: '8px',
                  marginBottom: '14px',
                  scrollbarWidth: 'thin',
                }}
              >
                {availableCategories.map((cat) => {
                  const isSelected = selectedGroup === cat.id;
                  const isCustom = cat.id === 'Mis Alimentos';
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedGroup(cat.id)}
                      style={{
                        whiteSpace: 'nowrap',
                        padding: '4px 10px',
                        borderRadius: '16px',
                        fontSize: '12px',
                        border: isSelected
                          ? '1px solid #91b6a1'
                          : isCustom
                          ? '1px solid rgba(145, 182, 161, 0.45)'
                          : '1px solid rgba(255, 255, 255, 0.1)',
                        background: isSelected
                          ? 'rgba(145, 182, 161, 0.25)'
                          : isCustom
                          ? 'rgba(145, 182, 161, 0.1)'
                          : 'rgba(255, 255, 255, 0.03)',
                        color: isSelected
                          ? '#91b6a1'
                          : isCustom
                          ? '#38bdf8'
                          : 'rgba(255, 255, 255, 0.7)',
                        cursor: 'pointer',
                        fontWeight: isSelected || isCustom ? 700 : 400,
                        display: 'flex',
                        alignItems: 'center',
                        gap: '5px',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <span>{cat.label}</span>
                      <span
                        style={{
                          fontSize: '12px',
                          padding: '0 4px',
                          borderRadius: '8px',
                          background: isSelected ? 'rgba(145, 182, 161, 0.3)' : 'rgba(255, 255, 255, 0.08)',
                          color: isSelected ? '#ffffff' : '#a4b0a8',
                        }}
                      >
                        {cat.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Lista de alimentos */}
              {loadingBase ? (
                <div style={{ textAlign: 'center', padding: '40px', color: '#a4b0a8', fontSize: '13px' }}>
                  Cargando catálogo oficial...
                </div>
              ) : filteredBaseFoods.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '40px', color: '#a4b0a8', fontSize: '13px' }}>
                  No se encontraron alimentos con ese término. Puedes buscar en <strong>Supermercado (Open Food)</strong> o <strong>Crear uno Personalizado</strong>.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {filteredBaseFoods.map((f) => {
                    const isSelected = selectedFood?.id === f.id;
                    const needsReview = getFoodCatalogReviewReason(f);
                    return (
                      <div key={f.id} className="food-selector-catalog-row" data-selected={isSelected}>
                        <div
                          role="button"
                          aria-pressed={isSelected}
                          tabIndex={0}
                          onClick={() => handleSelectFood(f)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handleSelectFood(f);
                            }
                          }}
                          className="food-selector-item-card"
                        >
                          <div className="food-selector-card-top">
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                              <span style={{ fontSize: '13px', fontWeight: 600, color: isSelected ? '#91b6a1' : '#ffffff' }}>
                                {f.nombre}
                              </span>
                              {f.esPersonalizado && (
                                <span
                                  style={{
                                    fontSize: '12px',
                                    padding: '1px 5px',
                                    borderRadius: '4px',
                                    background: 'rgba(145, 182, 161, 0.15)',
                                    color: '#91b6a1',
                                    border: '1px solid rgba(145, 182, 161, 0.3)',
                                    fontWeight: 700,
                                  }}
                                  title="Alimento personalizado sincronizado en la nube"
                                >
                                  ☁️ Mi Alimento
                                </span>
                              )}
                              {f.subgrupo && !f.esPersonalizado && (
                                <span
                                  style={{
                                    fontSize: '12px',
                                    padding: '1px 5px',
                                    borderRadius: '4px',
                                    background: 'rgba(255, 255, 255, 0.06)',
                                    color: '#a4b0a8',
                                    border: '1px solid rgba(255, 255, 255, 0.1)',
                                  }}
                                >
                                  {f.subgrupo}
                                </span>
                              )}
                            </div>
                          </div>
                          {needsReview ? <p className="food-catalog-review-note">Ficha por verificar</p> : <div className="food-selector-card-bottom">
                            <div style={{ fontSize: '12px', color: '#a4b0a8' }}>
                              {f.unidadesPorcion && f.cantidadPorcion && f.cantidadPorcion === f.cantidadBase
                                ? formatFoodUnitServing(f.unidadesPorcion, f.cantidadPorcion)
                                : `Base: ${f.cantidadBase} ${f.unidad}`} • {f.grupo}
                            </div>
                            <div style={{ textAlign: 'right' }}>
                              <span style={{ fontSize: '13px', fontWeight: 700, color: '#ffffff' }}>
                                {f.caloriasBase} kcal
                              </span>
                              <div style={{ fontSize: '12px', color: '#a4b0a8', marginTop: '2px' }}>
                                <span style={{ color: '#3b82f6', whiteSpace: 'nowrap' }}>P: {f.proteinaBase}g</span> •{' '}
                                <span style={{ color: '#10b981', whiteSpace: 'nowrap' }}>C: {f.carbohidratosBase}g</span> •{' '}
                                <span style={{ color: '#f59e0b', whiteSpace: 'nowrap' }}>G: {f.grasaBase}g</span>
                              </div>
                            </div>
                          </div>}
                        </div>
                        {f.esPersonalizado && (
                          <button type="button" className="food-selector-item-delete"
                            aria-label={`Eliminar «${f.nombre}» de mi catálogo`}
                            title={`Eliminar «${f.nombre}» de mi catálogo`}
                            onClick={() => void handleDeleteCustomFood(f.id, f.nombre)}>
                            <span aria-hidden="true">🗑️</span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* PESTAÑA 2: OPEN FOOD FACTS */}
          {activeSourceTab === 'openfoodfacts' && captureMode && (
            <React.Suspense fallback={<p role="status">Abriendo captura…</p>}>
              <SharedFoodCapture
                initialBarcode={captureMode === 'label' ? recognizedFood?.codigoBarras || offQuery : offQuery}
                initialMode={captureMode}
                initialFood={captureMode === 'label' ? recognizedFood : undefined}
                initialIdentity={captureMode === 'label' && barcodeQuery ? offIdentity : undefined}
                library={personalFoods}
                sharedCatalog={sharedCatalog}
                onBack={() => setCaptureMode(null)}
                onSelect={food => {
                  setCaptureMode(null);
                  updateOffQuery(food.codigoBarras || food.nombre);
                  setOffResults([food]);
                  setHasSearchedOff(true);
                  handleSelectFood(food);
                }}
                onSave={saveRecognizedFood}
                savingToLibrary={savingCustom}
              />
            </React.Suspense>
          )}
          {activeSourceTab === 'openfoodfacts' && !showSharedCapture && (
            <div>
              <p style={{ fontSize: '12px', color: 'rgba(255,255,255,0.7)', margin: '0 0 12px' }}>Busca por producto, marca o código de barras.</p>
              <div className="food-selector-supermarket-search-row">
                <div className="food-selector-supermarket-input-wrapper">
                  <input
                    type="text"
                    placeholder="Escribe el nombre de la marca o producto..."
                    value={offQuery}
                    maxLength={120}
                    onChange={(e) => updateOffQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSearchOff();
                      }
                    }}
                    className="food-selector-supermarket-input"
                    aria-label="Buscar producto en supermercado"
                  />
                  {offQuery.length > 0 && (
                    <button
                      type="button"
                      onClick={() => updateOffQuery('')}
                      className="food-selector-supermarket-clear-btn"
                      title="Borrar búsqueda"
                      aria-label="Borrar búsqueda"
                    >
                      ✕
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleSearchOff()}
                  disabled={searchingOff || offQuery.trim().length < 2}
                  className="food-selector-supermarket-btn"
                >
                  {searchingOff ? 'Buscando...' : 'Buscar'}
                </button>
              </div>

              <div className="food-selector-market-actions">
                <button type="button" className="food-selector-label-entry" onClick={() => {
                  setSelectedFood(null);
                  setCaptureMode('barcode');
                }}>Escanear código de barras</button>
                {sharedCatalog && !partialBarcode && <button type="button" className="food-selector-label-entry" onClick={() => setCaptureMode('label')}>
                  Fotografiar tabla nutricional
                </button>}
              </div>

              {/* Estado: Buscando */}
              {searchingOff && (
                <div style={{ textAlign: 'center', padding: '28px 16px', color: 'rgba(255,255,255,0.7)', fontSize: '13px' }}>
                  <div style={{ fontSize: '24px', marginBottom: '8px', animation: 'spin 1s linear infinite' }}>🔄</div>
                  <div>Consultando base de datos de supermercado...</div>
                </div>
              )}

              {partialBarcode && <BarcodeFoodPreview code={offQuery.trim()} identity={partialBarcode}
                onComplete={() => setCaptureMode('label')} />}
              {!searchingOff && hasSearchedOff && offResults.length === 0 && !partialBarcode && (
                <p className="food-selector-search-notice" role={offSearchFailed ? 'alert' : 'status'}>
                  {offSearchFailed
                    ? 'No pudimos consultar el supermercado. Vuelve a buscar o registra el producto desde su etiqueta.'
                    : 'No encontramos productos con macros completos para «' + offQuery + '».'}
                </p>
              )}

              {/* Lista de resultados encontrados */}
              {!searchingOff && offResults.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {offResults.map((f) => {
                    const isSelected = selectedFood?.id === f.id;

                    return (
                      <div
                        key={f.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleSelectFood(f)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleSelectFood(f);
                          }
                        }}
                        className="food-selector-item-card"
                        style={{
                          background: isSelected ? 'rgba(145, 182, 161, 0.15)' : 'rgba(255, 255, 255, 0.03)',
                          border: isSelected ? '1px solid #91b6a1' : '1px solid rgba(255, 255, 255, 0.06)',
                        }}
                      >
                        <div className="food-selector-card-top">
                          <div style={{ fontSize: '13px', fontWeight: 600, color: isSelected ? '#91b6a1' : '#ffffff' }}>
                            {f.nombre}
                          </div>
                          {f.marca && (
                            <span
                              style={{
                                fontSize: '12px',
                                padding: '2px 6px',
                                borderRadius: '4px',
                                background: 'rgba(145, 182, 161, 0.15)',
                                color: '#91b6a1',
                                fontWeight: 600,
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {f.marca}
                            </span>
                          )}
                        </div>
                        <div className="food-selector-card-bottom">
                          <div style={{ fontSize: '12px', color: '#a4b0a8' }}>
                            {f.cucharasPorcion && f.cantidadPorcion
                              ? formatFoodScoopPortion(f.cantidadPorcion, f.cucharasPorcion)
                              : f.unidadesPorcion && f.cantidadPorcion && f.cantidadBase === f.cantidadPorcion
                                ? formatFoodUnitServing(f.unidadesPorcion, f.cantidadPorcion)
                              : `Por ${f.cantidadBase} ${f.unidad === 'gr' ? 'g' : f.unidad}`}
                            {!f.cucharasPorcion && f.cantidadPorcion && f.cantidadPorcion !== f.cantidadBase && (
                              <div>Porción del envase: {f.cantidadPorcion} {f.unidad === 'gr' ? 'g' : f.unidad}</div>
                            )}
                            {f.fuente && <div>{f.fuente}</div>}
                          </div>
                          <div style={{ textAlign: 'right' }}>
                            <span style={{ fontSize: '13px', fontWeight: 700, color: '#ffffff' }}>
                              {f.caloriasBase} kcal
                            </span>
                            <div style={{ fontSize: '12px', color: '#a4b0a8', marginTop: '2px' }}>
                              <span style={{ color: '#3b82f6' }}>P: {f.proteinaBase}g</span> •{' '}
                              <span style={{ color: '#10b981' }}>C: {f.carbohidratosBase}g</span> •{' '}
                              <span style={{ color: '#f59e0b' }}>G: {f.grasaBase}g</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              {!searchingOff && hasSearchedOff && !partialBarcode && (
                <div className="food-selector-market-actions">
                  {recognizedFood && !needsServing && (
                    <button type="button" className="food-selector-label-entry" disabled={savingCustom} onClick={() => void saveRecognizedFood(recognizedFood)}>
                      {savingCustom ? 'Guardando…' : 'Guardar en mi biblioteca'}
                    </button>
                  )}
                  <button type="button" className="food-selector-label-entry" disabled={savingCustom} onClick={registerFromLabel}>
                    {needsServing ? 'Completar porción' : 'Registrar desde la etiqueta'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* PESTAÑA 3: CREAR PERSONALIZADO */}
          {activeSourceTab === 'custom' && captureMode === 'barcode' && (
            <React.Suspense fallback={<p role="status">Abriendo escáner.</p>}>
              <SharedFoodCapture
                initialBarcode={customSourceFood?.codigoBarras ?? ''}
                initialMode="barcode"
                library={personalFoods}
                sharedCatalog={sharedCatalog}
                onBack={() => setCaptureMode(null)}
                onSelect={resetCustomForm}
                onSave={saveRecognizedFood}
                onPersonalBarcode={useCustomBarcode}
                savingToLibrary={savingCustom}
              />
            </React.Suspense>
          )}
          {activeSourceTab === 'custom' && !showSharedCapture && (
            <form className="food-selector-custom-form" onSubmit={handleSaveCustomFood}
              onChange={event => {
                if (event.target instanceof HTMLInputElement && event.target.type === 'file') return;
                setCustomWarning(null);
                setCustomError(null);
                setCustomCaptureNotice('');
              }}>
              <div className="shared-food-actions">
                <button type="button" className="btn btn-ghost" disabled={savingCustom || readingCustomLabel}
                  onClick={() => setCaptureMode('barcode')}>Escanear código de barras</button>
                {aiLabelEnabled && <>
                  <button type="button" className="btn btn-ghost" disabled={savingCustom || readingCustomLabel}
                    onClick={() => customPhotoInput.current?.click()}>Tomar foto</button>
                  <button type="button" className="btn btn-ghost" disabled={savingCustom || readingCustomLabel}
                    onClick={() => customImageInput.current?.click()}>Subir imagen</button>
                  <input hidden ref={customPhotoInput} type="file" accept="image/*" capture="environment"
                    aria-label="Foto de la tabla nutricional" onChange={readCustomLabel} />
                  <input hidden ref={customImageInput} type="file" accept="image/*"
                    aria-label="Imagen de la tabla nutricional" onChange={readCustomLabel} />
                </>}
              </div>
              {aiLabelEnabled && <p className="food-selector-form-hint">Incluye la tabla completa y, si aparece en el mismo lado, el nombre del producto.</p>}
              {readingCustomLabel && <p role="status">Leyendo la tabla con Gemini.</p>}
              {customCaptureNotice && <p role="status">{customCaptureNotice}</p>}
              {customPrepared && <p className="food-selector-form-hint">Los valores corresponden al producto preparado. Se guardará con «(preparado)» en el nombre.</p>}
              <p className="food-selector-form-hint">Ingresa los macros para la misma cantidad que indica la etiqueta o tu receta.</p>

              <div>
                <label style={{ fontSize: '12px', color: 'rgba(255,255,255,0.7)', fontWeight: 600 }}>
                  NOMBRE DEL ALIMENTO / RECETA *
                </label>
                <input
                  type="text"
                  required
                  aria-label="Nombre del alimento o receta"
                  placeholder="Ej. Tostadas francesas proteicas"
                  value={customNombre}
                  onChange={(e) => setCustomNombre(e.target.value)}
                  style={{
                    width: '100%',
                    background: 'rgba(0, 0, 0, 0.4)',
                    border: '1px solid rgba(255, 255, 255, 0.15)',
                    borderRadius: '6px',
                    color: '#ffffff',
                    padding: '8px 12px',
                    marginTop: '4px',
                    fontSize: '13px',
                  }}
                />
              </div>

              {customSourceFood && <div className="food-selector-custom-portion">
                {customSourceFood.codigoBarras && <p className="food-selector-captured-barcode">Código de barras {customSourceFood.codigoBarras}</p>}
                <label className="food-selector-custom-category">
                  Marca (opcional)
                  <input value={customSourceFood.marca ?? ''} maxLength={80}
                    onChange={event => setCustomSourceFood({ ...customSourceFood, marca: event.target.value })} />
                </label>
                {(customUnidad === 'gr' || customUnidad === 'ml') && <label className="food-selector-custom-category">
                  Tamaño de porción ({customUnidad === 'gr' ? 'g' : 'ml'}, opcional)
                  <input type="number" min="0.001" max="10000" step="any"
                    value={customSourceFood.unidad === customUnidad ? customSourceFood.cantidadPorcion ?? '' : ''}
                    onChange={event => setCustomSourceFood({ ...customSourceFood, unidad: customUnidad,
                      cucharasPorcion: undefined, cantidadPorcion: event.target.value === '' ? undefined : event.target.valueAsNumber })} />
                </label>}
              </div>}

              <label className="food-selector-custom-category">
                Categoría
                <select value={customGrupo} onChange={(e) => setCustomGrupo(e.target.value as FoodGroup)}>
                  <option value="Mis Alimentos">Sin clasificar</option>
                  {FOOD_CATEGORIES.map(category => <option key={category} value={category}>{category}</option>)}
                </select>
              </label>

              <div className="food-selector-custom-portion">
                <div>
                  <label style={{ fontSize: '12px', color: 'rgba(255,255,255,0.7)', fontWeight: 600 }}>
                    CANTIDAD BASE *
                  </label>
                  <input
                    type="number"
                    required
                    aria-label="Cantidad base"
                    min="0.001"
                    step="any"
                    value={customCantidadBase}
                    onChange={(e) => setCustomCantidadBase(e.target.value === '' ? '' : e.target.valueAsNumber)}
                    style={{
                      width: '100%',
                      background: 'rgba(0, 0, 0, 0.4)',
                      border: '1px solid rgba(255, 255, 255, 0.15)',
                      borderRadius: '6px',
                      color: '#ffffff',
                      padding: '8px 12px',
                      marginTop: '4px',
                      fontSize: '13px',
                    }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '12px', color: 'rgba(255,255,255,0.7)', fontWeight: 600 }}>
                    UNIDAD DE MEDIDA *
                  </label>
                  <select
                    aria-label="Unidad de medida"
                    required
                    value={customUnidad === 'cápsula' ? 'capsula' : customUnidad}
                    onChange={(e) => {
                      const newUnidad = e.target.value;
                      setCustomUnidad(newUnidad);
                      if (newUnidad !== 'gr' && newUnidad !== 'ml' && customCantidadBase === 100) {
                        setCustomCantidadBase(1);
                      } else if ((newUnidad === 'gr' || newUnidad === 'ml') && customCantidadBase === 1) {
                        setCustomCantidadBase(100);
                      }
                    }}
                    style={{
                      width: '100%',
                      background: '#121829',
                      border: '1px solid rgba(255, 255, 255, 0.15)',
                      borderRadius: '6px',
                      color: '#ffffff',
                      padding: '8px 12px',
                      marginTop: '4px',
                      fontSize: '13px',
                    }}
                  >
                    <option value="" disabled>Selecciona la unidad</option>
                    <option value="gr">Gramos (gr)</option>
                    <option value="ml">Mililitros (ml)</option>
                    <option value="u">Unidad (u)</option>
                    <option value="Tajada">Tajada</option>
                    <option value="scoop">Scoop</option>
                    <option value="cucharada">Cucharada</option>
                    <option value="cucharadita">Cucharadita</option>
                    <option value="Taza">Taza</option>
                    <option value="vaso">Vaso</option>
                    <option value="tableta">Tableta</option>
                    <option value="sobre">Sobre</option>
                    <option value="capsula">Cápsula</option>
                    <option value="cápsula" style={{ display: 'none' }}>Cápsula</option>
                  </select>
                </div>
              </div>

              <div className="food-selector-custom-macros">
                <div>
                  <label style={{ fontSize: '12px', color: 'rgba(255,255,255,0.7)', fontWeight: 700 }}>
                    CALORÍAS
                  </label>
                  <input
                    type="number"
                    placeholder={hasCapturedLabel ? undefined : 'Auto'}
                    min="0"
                    step="any"
                    required={hasCapturedLabel}
                    aria-label="Calorías"
                    value={customCalorias}
                    onChange={(e) => setCustomCalorias(e.target.value === '' ? '' : Number(e.target.value))}
                    style={{
                      width: '100%',
                      background: 'rgba(0, 0, 0, 0.4)',
                      border: '1px solid rgba(255, 255, 255, 0.15)',
                      borderRadius: '6px',
                      color: '#ffffff',
                      padding: '8px',
                      marginTop: '4px',
                      fontSize: '12px',
                    }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '12px', color: '#3b82f6', fontWeight: 700 }}>
                    PROTEÍNA (g)
                  </label>
                  <input
                    type="number"
                    step="any"
                    placeholder="0"
                    min="0"
                    required
                    aria-label="Proteína (g)"
                    value={customProteina}
                    onChange={(e) => setCustomProteina(e.target.value === '' ? '' : Number(e.target.value))}
                    style={{
                      width: '100%',
                      background: 'rgba(0, 0, 0, 0.4)',
                      border: '1px solid rgba(255, 255, 255, 0.15)',
                      borderRadius: '6px',
                      color: '#ffffff',
                      padding: '8px',
                      marginTop: '4px',
                      fontSize: '12px',
                    }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '12px', color: '#10b981', fontWeight: 700 }}>
                    CARBOS (g)
                  </label>
                  <input
                    type="number"
                    step="any"
                    placeholder="0"
                    min="0"
                    required
                    aria-label="Carbohidratos (g)"
                    value={customCarbos}
                    onChange={(e) => setCustomCarbos(e.target.value === '' ? '' : Number(e.target.value))}
                    style={{
                      width: '100%',
                      background: 'rgba(0, 0, 0, 0.4)',
                      border: '1px solid rgba(255, 255, 255, 0.15)',
                      borderRadius: '6px',
                      color: '#ffffff',
                      padding: '8px',
                      marginTop: '4px',
                      fontSize: '12px',
                    }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '12px', color: '#f59e0b', fontWeight: 700 }}>
                    GRASA (g)
                  </label>
                  <input
                    type="number"
                    step="any"
                    placeholder="0"
                    min="0"
                    required
                    aria-label="Grasa (g)"
                    value={customGrasa}
                    onChange={(e) => setCustomGrasa(e.target.value === '' ? '' : Number(e.target.value))}
                    style={{
                      width: '100%',
                      background: 'rgba(0, 0, 0, 0.4)',
                      border: '1px solid rgba(255, 255, 255, 0.15)',
                      borderRadius: '6px',
                      color: '#ffffff',
                      padding: '8px',
                      marginTop: '4px',
                      fontSize: '12px',
                    }}
                  />
                </div>
              </div>

              {customError && <p className="food-selector-form-error" role="alert">{customError}</p>}
              {customWarning && (
                <div
                  style={{
                    background: 'rgba(245, 158, 11, 0.12)',
                    border: '1px solid #f59e0b',
                    borderRadius: '6px',
                    padding: '8px 12px',
                    fontSize: '12px',
                    color: '#f59e0b',
                  }}
                >
                  ⚠️ {customWarning} Presiona Guardar de nuevo para confirmar.
                </div>
              )}

              <button
                type="submit"
                disabled={savingCustom || readingCustomLabel}
                style={{
                  marginTop: '8px',
                  background: 'var(--theme-primary, #91b6a1)',
                  border: 'none',
                  borderRadius: '6px',
                  color: '#000000',
                  fontWeight: 800,
                  fontFamily: "'Inter', sans-serif",
                  padding: '10px',
                  fontSize: '12px',
                  cursor: 'pointer',
                }}
              >
                GUARDAR ALIMENTO EN MI BIBLIOTECA
              </button>
            </form>
          )}
          </>}
        </div>

        {/* FOOTER: AJUSTE DE PORCIÓN Y BOTÓN AGREGAR */}
        {selectedFood && !reportingFood && !showSharedCapture && activeSourceTab !== 'custom' && (
          <div className="food-selector-bottom-bar">
            {reviewReason ? <p className="food-catalog-review-note">{reviewReason} Puedes escoger otra ficha.</p> : <>
            <div className="food-selector-portion-controls">
              <span style={{ fontSize: '12px', fontWeight: 600, color: 'rgba(255,255,255,0.8)' }}>
                Porción:
              </span>
              <input
                type="number"
                aria-label="Cantidad a agregar"
                min="0"
                step="any"
                value={portionAmount || ''}
                onChange={(e) => setPortionAmount(Math.max(0, Number(e.target.value) || 0))}
                style={{
                  width: '80px',
                  background: 'rgba(0, 0, 0, 0.5)',
                  border: '1px solid #91b6a1',
                  borderRadius: '6px',
                  color: '#ffffff',
                  padding: '6px 10px',
                  fontSize: '13px',
                  fontWeight: 700,
                  textAlign: 'center',
                }}
              />
              {gramsPerUnit ? (
                <select className="nutrition-portion-measure" aria-label="Medida de la porción" value={portionMeasure}
                  onChange={event => handleChangePortionMeasure(event.target.value as FoodMeasurement)}>
                  <option value="u">Unidades</option>
                  <option value="gr">Gramos (g)</option>
                </select>
              ) : <span style={{ fontSize: '12px', color: '#a4b0a8' }}>{selectedFood.unidad}</span>}
              {!gramsPerUnit && suggestedPortion && (scoopLabel || suggestedPortion !== selectedFood.cantidadBase) && (
                <button type="button" className="food-selector-portion-preset" aria-pressed={portionAmount === suggestedPortion}
                  onClick={() => setPortionAmount(suggestedPortion)}>
                  {scoopLabel ?? (selectedFood.subgrupo === 'Aceites' && selectedFood.unidad === 'ml'
                    ? `${suggestedPortion} ml de referencia`
                    : `Porción del envase (${suggestedPortion} ${selectedFood.unidad === 'gr' ? 'g' : selectedFood.unidad})`)}
                </button>
              )}
            </div>
            {gramsPerUnit && (
              <div className="food-selector-unit-options">
                <span>{byUnit && portionAmount
                  ? formatFoodUnitServing(portionAmount, portionAmount * gramsPerUnit)
                  : formatFoodUnitServing(1, gramsPerUnit)}</span>
                {byUnit && [1, 2, 3, 4].map(count => (
                  <button key={count} type="button" className="food-selector-portion-preset"
                    aria-label={count === 1 ? '1 unidad' : `${count} unidades`}
                    aria-pressed={portionAmount === count} onClick={() => setPortionAmount(count)}>{count}</button>
                ))}
              </div>
            )}

            {/* Preview de macros calculados para esa porción */}
            <div style={{ fontSize: '12px', display: 'flex', gap: '10px', alignItems: 'center' }}>
              <span style={{ color: '#ffffff', fontWeight: 700 }}>
                {portionPreview.calorias} kcal
              </span>
              <span style={{ color: '#3b82f6' }}>P: {portionPreview.proteina}g</span>
              <span style={{ color: '#10b981' }}>C: {portionPreview.carbohidratos}g</span>
              <span style={{ color: '#f59e0b' }}>G: {portionPreview.grasa}g</span>
            </div>

            <button
              type="button"
              onClick={handleConfirmAdd}
              disabled={portionAmount <= 0}
              className="food-selector-bottom-btn"
              style={{
                background: 'var(--theme-primary, #91b6a1)',
                border: 'none',
                borderRadius: '8px',
                color: '#000000',
                padding: '8px 18px',
                fontSize: '12px',
                fontWeight: 800,
                fontFamily: "'Inter', sans-serif",
                cursor: 'pointer',
              }}
            >
              + AGREGAR A {mealName.toUpperCase()}
            </button>
            </>}
            {sharedCatalog && (
              <button ref={reportButton} type="button" className="btn btn-ghost food-catalog-report-button" onClick={() => {
                setReportNotice('');
                setReportingFood(selectedFood);
              }}>Reportar un error</button>
            )}
            {reportNotice && <p className="food-selector-library-status" role="status">{reportNotice}</p>}
          </div>
        )}
      </div>
    </div>
  );
};

export default FoodSelectorModal;
