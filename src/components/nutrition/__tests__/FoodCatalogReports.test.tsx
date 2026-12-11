// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { FoodSelectorModal } from '../FoodSelectorModal';
import { reportCatalogFood } from '../../../lib/foodCatalogReports';
import { BASE_FOOD_CATALOG, PENDING_FOOD_CATALOG } from '../../../data/foodCatalog';
import { getCustomFoods } from '../../../lib/nutritionEngine';

vi.mock('../../../lib/foodCatalogReports', async importOriginal => ({
  ...await importOriginal<typeof import('../../../lib/foodCatalogReports')>(),
  reportCatalogFood: vi.fn(),
}));

vi.mock('../../../lib/nutritionEngine', async importOriginal => ({
  ...await importOriginal<typeof import('../../../lib/nutritionEngine')>(),
  getCustomFoods: vi.fn().mockResolvedValue([]),
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.mocked(getCustomFoods).mockResolvedValue([]);
});

it('mantiene la salsa localizable para reportarla, sin ofrecer sus ceros como valores utilizables', async () => {
  const add = vi.fn();
  render(<FoodSelectorModal isOpen sharedCatalog mealName="Almuerzo" onAddFood={add} onClose={() => {}} />);
  fireEvent.change(screen.getByPlaceholderText(/Buscar alimento/i), { target: { value: 'salsa de tomate frito receta' } });
  const card = await screen.findByRole('button', { name: /Salsa de tomate frito Receta/ });
  expect(within(card).getByText('Ficha por verificar')).toBeTruthy();
  expect(within(card).queryByText('0 kcal')).toBeNull();
  fireEvent.click(card);
  expect(screen.queryByRole('button', { name: /agregar a almuerzo/i })).toBeNull();
  expect(add).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Reportar un error' }));
  fireEvent.change(screen.getByLabelText('¿Qué dato está mal?'), { target: { value: 'porcion' } });
  const details = screen.getByLabelText('Detalles (opcional)');
  fireEvent.change(details, { target: { value: 'La etiqueta indica 30 g por porción.' } });

  vi.mocked(reportCatalogFood).mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce('sent');
  fireEvent.click(screen.getByRole('button', { name: 'Enviar reporte' }));
  await screen.findByRole('alert');
  expect((details as HTMLTextAreaElement).value).toBe('La etiqueta indica 30 g por porción.');
  fireEvent.click(screen.getByRole('button', { name: 'Enviar reporte' }));
  await screen.findByText('Reporte enviado para revisión.');
  expect(reportCatalogFood).toHaveBeenLastCalledWith(
    expect.objectContaining({ id: 'evo_food_1143', cantidadBase: 100, unidad: 'gr' }), 'porcion', 'La etiqueta indica 30 g por porción.',
  );
});

it('conserva las fichas válidas con cero calorías y excluye las dudosas de las sustituciones', () => {
  expect(PENDING_FOOD_CATALOG.map(food => food.id)).toEqual(expect.arrayContaining(['evo_food_1143', 'evo_food_1376', 'evo_food_1549']));
  expect(BASE_FOOD_CATALOG.some(food => food.id === 'evo_food_1143')).toBe(false);
  expect(BASE_FOOD_CATALOG.find(food => food.id === 'evo_food_1189')?.caloriasBase).toBe(0);
  expect(BASE_FOOD_CATALOG.find(food => food.id === 'evo_custom_0039')?.caloriasBase).toBe(0);
});

it('permite reportar el nombre de una ficha de Mis Alimentos al seleccionarla', async () => {
  const personal = { id: '55555555-5555-4555-8555-555555555555', nombre: 'Whey Protien', grupo: 'Mis Alimentos',
    esPersonalizado: true, unidad: 'gr', cantidadBase: 100, caloriasBase: 370, proteinaBase: 78.8,
    carbohidratosBase: 5.5, grasaBase: 3.6 } as const;
  vi.mocked(getCustomFoods).mockResolvedValueOnce([personal]);
  vi.mocked(reportCatalogFood).mockResolvedValueOnce('sent');
  render(<FoodSelectorModal isOpen sharedCatalog mealName="Desayuno" onAddFood={vi.fn()} onClose={vi.fn()} />);
  fireEvent.change(screen.getByPlaceholderText(/Buscar alimento/i), { target: { value: 'Whey Protien' } });
  const card = await screen.findByRole('button', { name: /^Whey Protien/ });
  expect(screen.getByRole('button', { name: /^Eliminar «Whey Protien»/ })).toBeTruthy();
  expect(within(card).queryByRole('button', { name: /Eliminar/ })).toBeNull();
  fireEvent.click(card);
  expect(card.getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Reportar un error' }));
  fireEvent.change(screen.getByLabelText('¿Qué dato está mal?'), { target: { value: 'nombre' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar reporte' }));
  await screen.findByText('Reporte enviado para revisión.');
  expect(reportCatalogFood).toHaveBeenCalledWith(expect.objectContaining({ id: personal.id, esPersonalizado: true }), 'nombre', '');
});
