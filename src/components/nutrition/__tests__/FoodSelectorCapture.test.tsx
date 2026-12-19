// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readFoodLabelWithAi } from '../../../lib/foodLabelAi';
import { saveCustomFood } from '../../../lib/nutritionEngine';
import { findFoodByBarcode } from '../../../lib/sharedFoodCatalog';
import type { NutritionLabelReading } from '../../../lib/nutritionLabel';

vi.mock('../../../lib/foodLabelAi', () => ({ readFoodLabelWithAi: vi.fn() }));
vi.mock('../../../lib/nutritionEngine', async importOriginal => ({
  ...await importOriginal<typeof import('../../../lib/nutritionEngine')>(),
  getCustomFoods: vi.fn().mockResolvedValue([]),
  saveCustomFood: vi.fn(async food => food),
}));
vi.mock('../../../lib/sharedFoodCatalog', async importOriginal => ({
  ...await importOriginal<typeof import('../../../lib/sharedFoodCatalog')>(),
  findFoodByBarcode: vi.fn(),
}));
vi.mock('../../../data/foodCatalog', () => ({ BASE_FOOD_CATALOG: [], PENDING_FOOD_CATALOG: [] }));

const values = { cantidad_base: '100', unidad: 'ml', calorias: '58.2', proteina: '3.25', carbohidratos: '11.3', grasa: '0' } as const;
const serving = { cantidad_base: '200', unidad: 'ml' } as const;
const photo = new File(['foto'], 'etiqueta.jpg', { type: 'image/jpeg' });
const product = '7701101361344';

beforeEach(() => {
  vi.stubEnv('VITE_NUTRITION_LABEL_AI', 'true');
  vi.stubGlobal('navigator', Object.create(navigator, { onLine: { value: true } }));
  vi.resetModules();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function createFood() {
  const { FoodSelectorModal } = await import('../FoodSelectorModal');
  render(<FoodSelectorModal isOpen onClose={vi.fn()} mealName="Desayuno" onAddFood={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /Crear/i }));
}

function upload(label: string, reading: NutritionLabelReading | null) {
  vi.mocked(readFoodLabelWithAi).mockResolvedValueOnce({ reading, autoAccept: false });
  fireEvent.change(screen.getByLabelText(label), { target: { files: [photo] } });
}

async function lookUpBarcode() {
  fireEvent.click(screen.getByRole('button', { name: 'Escanear código de barras' }));
  fireEvent.change(await screen.findByLabelText('Código de barras del empaque'), { target: { value: product } });
  fireEvent.click(screen.getByRole('button', { name: 'Consultar producto' }));
}

it.each(['Foto', 'Imagen'])('carga y guarda los datos impresos desde %s sin una segunda confirmación de lectura', async source => {
  await createFood();
  expect(screen.getByLabelText('Foto de la tabla nutricional')).toHaveAttribute('capture', 'environment');
  expect(screen.getByLabelText('Imagen de la tabla nutricional')).not.toHaveAttribute('capture');
  upload(`${source} de la tabla nutricional`, { values, serving, multipleColumns: false, identity: { name: 'Yogur natural', brand: 'Marca visible' } });
  await screen.findByText('Datos de la etiqueta cargados con Gemini.');

  expect(readFoodLabelWithAi).toHaveBeenCalledExactlyOnceWith(photo, expect.any(AbortSignal), 'personal');
  expect(screen.getByLabelText('Nombre del alimento o receta')).toHaveValue('Yogur natural');
  expect(screen.getByLabelText('Cantidad base')).toHaveValue(100);
  expect(screen.getByLabelText('Unidad de medida')).toHaveValue('ml');
  expect(screen.getByLabelText('Tamaño de porción (ml, opcional)')).toHaveValue(200);
  expect(screen.getByLabelText('Marca (opcional)')).toHaveValue('Marca visible');
  expect(screen.getByLabelText('Calorías')).toHaveValue(58.2);
  expect(screen.getByLabelText('Proteína (g)')).toHaveValue(3.25);
  expect(screen.getByLabelText('Carbohidratos (g)')).toHaveValue(11.3);
  expect(screen.getByLabelText('Grasa (g)')).toHaveValue(0);

  fireEvent.submit(screen.getByRole('button', { name: /Guardar alimento en mi biblioteca/i }).closest('form')!);
  await waitFor(() => expect(saveCustomFood).toHaveBeenCalledWith(expect.objectContaining({
    nombre: 'Yogur natural', marca: 'Marca visible', cantidadBase: 100, unidad: 'ml', cantidadPorcion: 200,
    caloriasBase: 58.2, proteinaBase: 3.25, carbohidratosBase: 11.3, grasaBase: 0, fuente: 'Gemini',
  })));
});

it('carga un código completo desde el catálogo sin consumir Gemini', async () => {
  vi.mocked(findFoodByBarcode).mockResolvedValueOnce({
    food: { id: 'product', nombre: 'Producto de prueba', grupo: 'Bebidas y Varios', unidad: 'ml', cantidadBase: 100,
      cantidadPorcion: 200, caloriasBase: 58, proteinaBase: 3.2, carbohidratosBase: 11.3, grasaBase: 0 },
    identity: null, lookupFailed: false,
  });
  await createFood();
  await lookUpBarcode();
  await screen.findByText('Datos del producto cargados desde el catálogo.');

  expect(screen.getByLabelText('Nombre del alimento o receta')).toHaveValue('Producto de prueba');
  expect(screen.getByLabelText('Grasa (g)')).toHaveValue(0);
  expect(screen.getByText('Código de barras 07701101361344')).toBeVisible();
  expect(readFoodLabelWithAi).not.toHaveBeenCalled();
});

it('conserva el nombre identificado por código aunque la foto solo muestre la tabla', async () => {
  vi.mocked(findFoodByBarcode).mockResolvedValueOnce({
    food: undefined, identity: { nombre: 'Yogur del catálogo', marca: 'Marca del catálogo' }, lookupFailed: false,
  });
  await createFood();
  await lookUpBarcode();
  await screen.findByText(/Producto identificado/);
  upload('Imagen de la tabla nutricional', { values, multipleColumns: false });
  await screen.findByText('Datos de la etiqueta cargados con Gemini.');

  expect(screen.getByLabelText('Nombre del alimento o receta')).toHaveValue('Yogur del catálogo');
  expect(screen.getByLabelText('Marca (opcional)')).toHaveValue('Marca del catálogo');
  expect(screen.getByLabelText('Tamaño de porción (ml, opcional)')).toHaveValue(null);
});

it('pide el nombre y la cifra ilegible en lugar de llenar campos con suposiciones', async () => {
  await createFood();
  upload('Imagen de la tabla nutricional', { values: { ...values, grasa: undefined }, multipleColumns: false });
  await screen.findByText(/nombre del alimento, grasa total/);

  expect(screen.getByLabelText('Nombre del alimento o receta')).toHaveValue('');
  expect(screen.getByLabelText('Grasa (g)')).toHaveValue(null);
  expect(screen.getByLabelText('Carbohidratos (g)')).toHaveValue(11.3);
  fireEvent.submit(screen.getByRole('button', { name: /Guardar alimento en mi biblioteca/i }).closest('form')!);
  expect(saveCustomFood).not.toHaveBeenCalled();
});

it('mantiene disponible el formulario si falla Gemini', async () => {
  await createFood();
  vi.mocked(readFoodLabelWithAi).mockResolvedValueOnce(undefined);
  fireEvent.change(screen.getByLabelText('Foto de la tabla nutricional'), { target: { files: [photo] } });
  await screen.findByRole('alert');

  expect(screen.getByText(/Gemini no está disponible/)).toBeVisible();
  expect(screen.getByLabelText('Nombre del alimento o receta')).toBeEnabled();
  expect(readFoodLabelWithAi).toHaveBeenCalledTimes(1);
});

it('puede volver a Crear alimento y subir otra imagen mientras llega una lectura cancelada', async () => {
  await createFood();
  let finishFirst!: (value: Awaited<ReturnType<typeof readFoodLabelWithAi>>) => void;
  vi.mocked(readFoodLabelWithAi).mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; }));
  fireEvent.change(screen.getByLabelText('Foto de la tabla nutricional'), { target: { files: [photo] } });
  await waitFor(() => expect(readFoodLabelWithAi).toHaveBeenCalledTimes(1));
  const firstSignal = vi.mocked(readFoodLabelWithAi).mock.calls[0][1];
  expect(screen.getByRole('button', { name: 'Subir imagen' })).toBeDisabled();

  fireEvent.click(screen.getByRole('button', { name: 'Catálogo Base' }));
  expect(firstSignal.aborted).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: /Crear alimento/i }));
  expect(screen.getByRole('button', { name: 'Subir imagen' })).toBeEnabled();
  upload('Imagen de la tabla nutricional', { values, multipleColumns: false, identity: { name: 'Lectura nueva' } });
  await screen.findByText('Datos de la etiqueta cargados con Gemini.');

  await act(async () => finishFirst({ reading: {
    values, multipleColumns: false, identity: { name: 'Lectura cancelada' },
  }, autoAccept: false }));
  expect(screen.getByLabelText('Nombre del alimento o receta')).toHaveValue('Lectura nueva');
});
