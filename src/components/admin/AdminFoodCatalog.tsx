import { useEffect, useState, type FormEvent } from 'react';
import { normalizeFoodBarcode } from '../../lib/foodBarcode';
import { correctedFood, listFoodCatalogCorrections, searchCorrectedFoods, withFoodCatalogCorrection } from '../../lib/foodCatalogCorrections';
import { lookupOpenFoodFactsBarcode, normalizeFoodSearchText, searchOpenFoodFacts } from '../../lib/openFoodFacts';
import { mergeSupermarketFoods, searchSharedFoods } from '../../lib/sharedFoodCatalog';
import { supabase } from '../../lib/supabaseClient';
import type { FoodItem } from '../../types/nutrition.types';
import FoodCatalogCorrectionForm from './FoodCatalogCorrectionForm';
import './FoodCatalogReports.css';

const PAGE_SIZE = 20;
type Scope = 'catalog' | 'personal' | 'supermarket';
type Result = { alimento: FoodItem; propietario_id?: string; propietario_nombre?: string };

async function searchExternalFoods(term: string, code: string | null): Promise<FoodItem[]> {
  if (!code) return searchOpenFoodFacts(term);
  const product = await lookupOpenFoodFactsBarcode(code);
  if (!product) return [];
  if (product.food) return [product.food];
  const number = (value: number | string | undefined) => value === '' || value === undefined ? NaN : Number(value);
  return [{
    id: `off_${code}`, codigoBarras: code, nombre: product.nombre, marca: product.marca,
    grupo: 'Bebidas y Varios', unidad: product.unidad ?? '', cantidadBase: number(product.nutrition?.cantidad_base),
    cantidadPorcion: product.cantidadPorcion, caloriasBase: number(product.nutrition?.calorias),
    proteinaBase: number(product.nutrition?.proteina), carbohidratosBase: number(product.nutrition?.carbohidratos),
    grasaBase: number(product.nutrition?.grasa), fuente: 'Open Food Facts',
  }];
}

async function findFoods(term: string, scope: Scope, page: number): Promise<Result[]> {
  const offset = page * PAGE_SIZE;
  if (scope === 'personal') {
    const { data, error } = await supabase.rpc('buscar_alimentos_personales_admin', { p_busqueda: term, p_offset: offset });
    if (error) throw error;
    return data ?? [];
  }

  const code = normalizeFoodBarcode(term);
  const tokens = normalizeFoodSearchText(term).match(/[\p{L}\p{N}]+/gu) ?? [];
  const [rows, { BASE_FOOD_CATALOG, PENDING_FOOD_CATALOG }, external] = await Promise.all([
    listFoodCatalogCorrections(true),
    import('../../data/foodCatalog'),
    scope === 'catalog' ? searchSharedFoods(term) : searchExternalFoods(term, code),
  ]);
  const corrections = new Map(rows.map(row => [row.clave, row]));
  const correct = (food: FoodItem) => withFoodCatalogCorrection(food, corrections);
  const matches = (food: FoodItem) => {
    if (code && normalizeFoodBarcode(food.codigoBarras ?? '') === code) return true;
    const searchable = normalizeFoodSearchText(`${food.nombre} ${food.marca ?? ''} ${food.id}`);
    return !!tokens.length && tokens.every(token => searchable.includes(token));
  };
  const local = scope === 'catalog' ? [...BASE_FOOD_CATALOG, ...PENDING_FOOD_CATALOG]
    .flatMap(food => {
      const updated = correct(food);
      return matches(food) || matches(updated) ? [updated] : [];
    }) : [];
  const published = code ? rows.filter(row => row.clave === code).map(row => correctedFood(row))
    : searchCorrectedFoods(term, corrections);
  return mergeSupermarketFoods(local, [...external.map(correct), ...published])
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
    .slice(offset, offset + PAGE_SIZE + 1).map(alimento => ({ alimento }));
}

export default function AdminFoodCatalog() {
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<Scope>('catalog');
  const [search, setSearch] = useState<{ term: string; scope: Scope; page: number } | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [editing, setEditing] = useState<Result | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!search) return;
    let active = true;
    setStatus('loading');
    findFoods(search.term, search.scope, search.page).then(rows => {
      if (!active) return;
      setResults(rows);
      setStatus('ready');
    }, () => { if (active) setStatus('error'); });
    return () => { active = false; };
  }, [search]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const term = query.trim();
    if (term.length < 2) return;
    setNotice('');
    setSearch({ term, scope, page: 0 });
  }

  return <section className="food-catalog-reports" aria-label="Editar catálogo de alimentos">
    <form className="food-admin-search" onSubmit={submit}>
      <label>Buscar en
        <select value={scope} disabled={!!editing} onChange={event => setScope(event.target.value as Scope)}>
          <option value="catalog">Catálogo compartido</option>
          <option value="personal">Bibliotecas personales</option>
          <option value="supermarket">Open Food Facts</option>
        </select>
      </label>
      <label>Nombre, marca o código
        <input type="search" value={query} onChange={event => setQuery(event.target.value)} required maxLength={120} disabled={!!editing} />
      </label>
      <button type="submit" className="btn btn-primary" disabled={!!editing || query.trim().length < 2}>Buscar</button>
    </form>
    {notice && <p role="status">{notice}</p>}
    {status === 'loading' && <p role="status">Buscando alimentos…</p>}
    {status === 'error' && <p role="alert">No se pudo consultar el catálogo. Intenta buscar de nuevo.</p>}
    {status === 'ready' && results.length === 0 && <p>No se encontraron alimentos.</p>}
    {status === 'ready' && results.slice(0, PAGE_SIZE).map(result => {
      const { alimento, propietario_id: ownerId, propietario_nombre: ownerName } = result;
      const id = ownerId ? `personal_${alimento.id}` : String(alimento.id);
      return <article key={`${ownerId ?? 'catalog'}:${id}`}>
        <h3>{alimento.nombre}</h3>
        <p>{[ownerName ? `Biblioteca de ${ownerName}` : alimento.fuente ?? alimento.grupo,
          alimento.codigoBarras, Number.isFinite(alimento.caloriasBase) ? `${alimento.caloriasBase} kcal por ${alimento.cantidadBase} ${alimento.unidad}` : null].filter(Boolean).join(' · ')}</p>
        {editing === result ? <FoodCatalogCorrectionForm foodId={id} ownerId={ownerId} snapshot={alimento}
          onCancel={() => setEditing(null)} onSaved={() => {
            setEditing(null);
            setNotice(ownerId ? 'Corrección guardada en la biblioteca personal.' : 'Corrección publicada en el catálogo.');
            setSearch(current => current && { ...current });
          }} /> : <button type="button" className="btn btn-ghost" disabled={!!editing} onClick={() => {
            setNotice('');
            setEditing(result);
          }}>Editar ficha</button>}
      </article>;
    })}
    {status === 'ready' && search && (search.page > 0 || results.length > PAGE_SIZE) && <div className="food-catalog-pagination">
      <button type="button" className="btn btn-ghost" disabled={!!editing || search.page === 0}
        onClick={() => setSearch({ ...search, page: search.page - 1 })}>Anterior</button>
      <span>Página {search.page + 1}</span>
      <button type="button" className="btn btn-ghost" disabled={!!editing || results.length <= PAGE_SIZE}
        onClick={() => setSearch({ ...search, page: search.page + 1 })}>Siguiente</button>
    </div>}
  </section>;
}
