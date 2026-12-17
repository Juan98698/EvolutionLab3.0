// @vitest-environment happy-dom
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { FoodSelectorModal } from '../FoodSelectorModal';

vi.mock('../../../data/foodCatalog', async () => {
  const { default: catalog } = await import('../../../data/masterFoodCatalog.json');
  const displayedIds = new Set([
    'evo_food_0162', 'evo_food_0464', 'evo_food_0550', 'evo_food_1383',
    'evo_food_1703', 'evo_food_1719', 'evo_food_1734',
  ]);
  return {
    BASE_FOOD_CATALOG: catalog.filter(food => displayedIds.has(food.id)),
    PENDING_FOOD_CATALOG: [],
  };
});

// Mock nutritionEngine
const mockGetCustomFoods = vi.fn().mockResolvedValue([]);
const mockSaveCustomFood = vi.fn();
const mockDeleteCustomFood = vi.fn();

vi.mock('../../../lib/nutritionEngine', async () => {
  const actual: any = await vi.importActual('../../../lib/nutritionEngine');
  return {
    ...actual,
    getCustomFoods: (...args: any[]) => mockGetCustomFoods(...args),
    saveCustomFood: (...args: any[]) => mockSaveCustomFood(...args),
    deleteCustomFood: (...args: any[]) => mockDeleteCustomFood(...args),
    searchOpenFoodFacts: vi.fn().mockResolvedValue([]),
  };
});

describe('FoodSelectorModal — Unidades de Medida en Creación de Alimentos', () => {
  const onAddFoodMock = vi.fn();
  const onCloseMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  const renderModalInCreateTab = () => {
    render(
      <FoodSelectorModal
        isOpen={true}
        onClose={onCloseMock}
        mealName="Desayuno"
        onAddFood={onAddFoodMock}
      />
    );

    // Navegar a la pestaña '✍️ Crear'
    const createTabBtn = screen.getByRole('button', { name: /Crear/i });
    fireEvent.click(createTabBtn);

    const unitSelect = screen.getByRole('combobox', { name: 'Unidad de medida' });
    const baseAmountInput = screen.getByDisplayValue('100');

    return { unitSelect, baseAmountInput };
  };

  it('debe contener todas las unidades requeridas: cucharadita, tableta, vaso, sobre, capsula junto con las previas', () => {
    const { unitSelect } = renderModalInCreateTab();

    const expectedUnits = [
      { value: 'gr', label: 'Gramos (gr)' },
      { value: 'ml', label: 'Mililitros (ml)' },
      { value: 'u', label: 'Unidad (u)' },
      { value: 'Tajada', label: 'Tajada' },
      { value: 'scoop', label: 'Scoop' },
      { value: 'cucharada', label: 'Cucharada' },
      { value: 'cucharadita', label: 'Cucharadita' },
      { value: 'Taza', label: 'Taza' },
      { value: 'vaso', label: 'Vaso' },
      { value: 'tableta', label: 'Tableta' },
      { value: 'sobre', label: 'Sobre' },
      { value: 'capsula', label: 'Cápsula' },
    ];

    const options = Array.from(unitSelect.querySelectorAll('option')).filter(
      (opt) => (opt as HTMLOptionElement).style.display !== 'none'
    );

    expectedUnits.forEach(({ value, label }) => {
      const match = options.find((opt) => opt.value === value);
      expect(match, `Opción con value="${value}" debe estar presente en el select`).toBeDefined();
      expect(match?.textContent).toBe(label);
    });
  });

  it('debe adaptar la cantidad base a 1 al seleccionar unidades discretas (tableta, capsula, sobre, etc.) y volver a 100 con gr o ml', () => {
    const { unitSelect } = renderModalInCreateTab();

    // Estado inicial en gr: 100
    expect(screen.getByDisplayValue('100')).toBeInTheDocument();

    // 1. Cambiar a tableta -> debe cambiar a 1
    fireEvent.change(unitSelect, { target: { value: 'tableta' } });
    expect(screen.getByDisplayValue('1')).toBeInTheDocument();

    // 2. Cambiar a capsula -> permanece en 1
    fireEvent.change(unitSelect, { target: { value: 'capsula' } });
    expect(screen.getByDisplayValue('1')).toBeInTheDocument();

    // 3. Cambiar a sobre -> permanece en 1
    fireEvent.change(unitSelect, { target: { value: 'sobre' } });
    expect(screen.getByDisplayValue('1')).toBeInTheDocument();

    // 4. Cambiar a cucharadita -> permanece en 1
    fireEvent.change(unitSelect, { target: { value: 'cucharadita' } });
    expect(screen.getByDisplayValue('1')).toBeInTheDocument();

    // 5. Cambiar a vaso -> permanece en 1
    fireEvent.change(unitSelect, { target: { value: 'vaso' } });
    expect(screen.getByDisplayValue('1')).toBeInTheDocument();

    // 6. Cambiar de nuevo a ml -> debe restaurar a 100
    fireEvent.change(unitSelect, { target: { value: 'ml' } });
    expect(screen.getByDisplayValue('100')).toBeInTheDocument();

    // 7. Cambiar de nuevo a gr -> permanece en 100
    fireEvent.change(unitSelect, { target: { value: 'gr' } });
    expect(screen.getByDisplayValue('100')).toBeInTheDocument();
  });

  it('conserva la categoría y unidad al crear un suplemento y permite encontrarlo en ambos filtros', async () => {
    const { unitSelect } = renderModalInCreateTab();

    // Llenar formulario
    const nameInput = screen.getByPlaceholderText(/Tostadas francesas/i);
    fireEvent.change(nameInput, { target: { value: 'Omega 3 Ultra Puro' } });

    // Seleccionar cápsula
    fireEvent.change(unitSelect, { target: { value: 'capsula' } });
    expect(screen.getByDisplayValue('1')).toBeInTheDocument();

    const calInput = screen.getByPlaceholderText('Auto');
    fireEvent.change(calInput, { target: { value: '9' } });

    fireEvent.change(screen.getByRole('combobox', { name: 'Categoría' }), { target: { value: 'Suplementación' } });
    fireEvent.change(screen.getByLabelText('Proteína (g)'), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText('Carbohidratos (g)'), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText('Grasa (g)'), { target: { value: '1.0' } });

    const mockSavedFood = {
      id: 'custom_omega3',
      nombre: 'Omega 3 Ultra Puro',
      grupo: 'Suplementación',
      cantidadBase: 1,
      unidad: 'capsula',
      caloriasBase: 9,
      proteinaBase: 0,
      carbohidratosBase: 0,
      grasaBase: 1.0,
      esPersonalizado: true,
      fuente: 'Personalizado',
    };
    mockSaveCustomFood.mockResolvedValueOnce(mockSavedFood);

    const submitBtn = screen.getByRole('button', { name: /GUARDAR ALIMENTO EN MI BIBLIOTECA/i });
    const form = submitBtn.closest('form')!;
    await act(async () => {
      fireEvent.submit(form);
    });

    expect(mockSaveCustomFood).toHaveBeenCalledWith(
      expect.objectContaining({
        nombre: 'Omega 3 Ultra Puro',
        grupo: 'Suplementación',
        unidad: 'capsula',
        cantidadBase: 1,
        caloriasBase: 9,
      })
    );
    const filter = screen.getByTitle('Filtrar por categoría o grupo de alimentos');
    expect(filter).toHaveValue('Mis Alimentos');
    fireEvent.change(filter, { target: { value: 'Suplementación' } });
    expect(screen.getByRole('button', { name: /^Omega 3 Ultra Puro/i })).toBeInTheDocument();
  });

  it('guarda la arepa de referencia por una unidad de 52 g y por 100 g', async () => {
    render(<FoodSelectorModal isOpen onClose={onCloseMock} mealName="Desayuno" onAddFood={onAddFoodMock} />);
    const arepa = await screen.findByRole('button', { name: /^Arepa de maíz mediana/ });
    fireEvent.click(arepa);

    expect(screen.getByLabelText('Medida de la porción')).toHaveValue('u');
    expect(screen.getByLabelText('Cantidad a agregar')).toHaveValue(1);
    fireEvent.click(screen.getByRole('button', { name: /agregar a.*desayuno/i }));
    expect(onAddFoodMock).toHaveBeenLastCalledWith(expect.objectContaining({
      foodId: 'evo_food_1383', unidad: 'u', cantidad: 1, gramosPorUnidad: 52,
      calorias: 84, proteina: 2.1, carbohidratos: 18.9, grasa: 0,
    }));

    fireEvent.click(screen.getByRole('button', { name: /^Arepa de maíz mediana/ }));
    fireEvent.change(screen.getByLabelText('Medida de la porción'), { target: { value: 'gr' } });
    const amount = screen.getByLabelText('Cantidad a agregar');
    expect(amount).toHaveValue(52);
    fireEvent.change(amount, { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: /agregar a.*desayuno/i }));
    expect(onAddFoodMock).toHaveBeenLastCalledWith(expect.objectContaining({
      foodId: 'evo_food_1383', unidad: 'gr', cantidad: 100, gramosPorUnidad: 52,
      calorias: 162, proteina: 4.1, carbohidratos: 36.3, grasa: 0,
    }));
  });

  it('agrega el atún en aceite de soya con los macros de la porción escurrida', async () => {
    render(<FoodSelectorModal isOpen onClose={onCloseMock} mealName="Desayuno" onAddFood={onAddFoodMock} />);
    const tuna = await screen.findByRole('button', { name: /^Atún escurrido en aceite de soya/ });
    expect(tuna).toHaveTextContent('Base: 113 gr');
    fireEvent.click(tuna);

    expect(screen.getByLabelText('Cantidad a agregar')).toHaveValue(113);
    fireEvent.click(screen.getByRole('button', { name: /agregar a.*desayuno/i }));
    expect(onAddFoodMock).toHaveBeenLastCalledWith(expect.objectContaining({
      foodId: 'evo_food_0464', unidad: 'gr', cantidad: 113, cantidadBase: 113,
      calorias: 140, proteina: 23, carbohidratos: 0, grasa: 5,
    }));
  });

  it.each([
    ['Carne de Res / Vacuno', 'punta de anca parrilla', /^Punta de anca/, 'evo_food_1703', 578, 52.8, 0, 39],
    ['Carne de Res / Vacuno', 'churrasco asado', /^Churrasco/, 'evo_food_0162', 350, 66.4, 0.8, 9],
    ['Carne de Cerdo', 'canon frito', /^Cañón de cerdo/, 'evo_food_1719', 512, 65.8, 0, 27.8],
    ['Carne de Cordero / Ovino', 'jarrete estofado', /^Jarrete delantero/, 'evo_food_1734', 418, 66.6, 0, 16.8],
  ] as const)('agrega 200 g de %s al buscar %s', async (group, query, name, foodId, calorias, proteina, carbohidratos, grasa) => {
    render(<FoodSelectorModal isOpen onClose={onCloseMock} mealName="Desayuno" onAddFood={onAddFoodMock} />);
    const search = await screen.findByRole('textbox', { name: 'Buscar por nombre, marca o código de barras' });
    await screen.findByRole('option', { name: new RegExp(group) });
    fireEvent.change(screen.getByTitle('Filtrar por categoría o grupo de alimentos'), { target: { value: group } });
    fireEvent.change(search, { target: { value: query } });
    const cut = screen.getByRole('button', { name });
    expect(cut).toHaveTextContent('Base: 100 gr');
    fireEvent.click(cut);
    fireEvent.change(screen.getByLabelText('Cantidad a agregar'), { target: { value: '200' } });
    fireEvent.click(screen.getByRole('button', { name: /agregar a.*desayuno/i }));
    expect(onAddFoodMock).toHaveBeenLastCalledWith(expect.objectContaining({
      foodId, unidad: 'gr', cantidad: 200, cantidadBase: 100, calorias, proteina, carbohidratos, grasa,
    }));
  });

  it('agrega aceite en ml con una cantidad editable y escala sus macros', async () => {
    render(<FoodSelectorModal isOpen onClose={onCloseMock} mealName="Desayuno" onAddFood={onAddFoodMock} />);
    const oil = await screen.findByRole('button', { name: /^Aceite de ajonjolí o sésamo/ });
    expect(oil).toHaveTextContent('Base: 100 ml');
    expect(oil).toHaveTextContent('826 kcal');
    fireEvent.click(oil);

    const amount = screen.getByLabelText('Cantidad a agregar');
    expect(amount).toHaveValue(5);
    fireEvent.change(amount, { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: '5 ml de referencia' }));
    expect(amount).toHaveValue(5);
    fireEvent.click(screen.getByRole('button', { name: /agregar a.*desayuno/i }));
    expect(onAddFoodMock).toHaveBeenLastCalledWith(expect.objectContaining({
      foodId: 'evo_food_0550', unidad: 'ml', cantidad: 5, cantidadBase: 100,
      calorias: 41, proteina: 0, carbohidratos: 0, grasa: 4.6, caloriasBase: 826, grasaBase: 91.8,
    }));
  });
});
