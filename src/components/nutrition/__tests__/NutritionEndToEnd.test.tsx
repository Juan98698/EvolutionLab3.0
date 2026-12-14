// @vitest-environment happy-dom
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NutritionPlannerModal } from '../NutritionPlannerModal';
import { AthleteNutritionCard } from '../../dashboard/AthleteNutritionCard';
import AnthropometryModal from '../../trainer/modals/AnthropometryModal';
import { Profile, ValoracionAntropometrica } from '../../../types/database.types';
import { NutritionPlan, NutritionDay, Meal, FoodGroup } from '../../../types/nutrition.types';
import { formatIntakeDate, intakeDateKey, intakeDateOffset, type IntakeRecord } from '../../../lib/nutritionIntake';
import { TrainerNutritionIntakeModal } from '../TrainerNutritionIntakeModal';

// Mock Supabase
let currentTable = '';
const intakeRows = new Map<string, IntakeRecord>();
const mockSupabaseData: { remotePlan: any; remoteValuation: any } = {
  remotePlan: null,
  remoteValuation: null,
};

vi.mock('../../../lib/supabaseClient', () => {
  const mockQuery = () => {
    const obj: any = {};
    obj.select = vi.fn().mockReturnValue(obj);
    obj.eq = vi.fn().mockReturnValue(obj);
    obj.order = vi.fn().mockReturnValue(obj);
    obj.limit = vi.fn().mockReturnValue(obj);
    obj.abortSignal = vi.fn().mockReturnValue(obj);
    obj.insert = vi.fn().mockImplementation((plans: any[]) => {
      mockSupabaseData.remotePlan = { ...plans[0], id: 'plan-new-id' };
      return obj;
    });
    obj.update = vi.fn().mockReturnValue(obj);
    obj.single = vi.fn().mockImplementation(() => Promise.resolve({ data: mockSupabaseData.remotePlan, error: null }));
    obj.maybeSingle = vi.fn().mockImplementation(() => {
      const data = currentTable === 'valoraciones_antropometricas' ? mockSupabaseData.remoteValuation : mockSupabaseData.remotePlan;
      return Promise.resolve({ data, error: null });
    });
    obj.upsert = vi.fn().mockImplementation((plan: any) => {
      mockSupabaseData.remotePlan = plan;
      return Promise.resolve({ error: null });
    });
    obj.then = (resolve: any) => Promise.resolve({ data: mockSupabaseData.remotePlan, error: null }).then(resolve);
    return obj;
  };

  return {
    supabase: {
      rpc: vi.fn(async (_name: string, args) => {
        const row = { cliente_id: args.p_cliente_id, fecha: args.p_fecha, clave: args.p_clave,
          datos: args.p_datos, modificado_at: args.p_modificado_at, operacion: args.p_operacion };
        intakeRows.set(JSON.stringify([row.cliente_id, row.fecha, row.clave]), row);
        return { data: row, error: null };
      }),
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'trainer-uuid' } } }),
      },
      from: vi.fn((table: string) => {
        if (table === 'registros_consumo_nutricional') {
          let from = '';
          let to = '';
          const query = {
            select: () => query, eq: () => query, order: () => query, range: () => query, abortSignal: () => query,
            gte: (_field: string, value: string) => { from = value; return query; },
            lte: (_field: string, value: string) => { to = value; return query; },
            then: (resolve: (value: { data: IntakeRecord[]; error: null }) => void) =>
              Promise.resolve({ data: [...intakeRows.values()].filter(row => row.fecha >= from && row.fecha <= to), error: null }).then(resolve),
          };
          return query;
        }
        currentTable = table;
        return mockQuery();
      }),
    },
  };
});

// Mock SupabaseContext
vi.mock('../../../context/SupabaseContext', () => ({
  useSupabase: () => ({
    user: { id: 'athlete-123' },
    profile: {
      id: 'athlete-123',
      email: 'atleta@test.com',
      nombre: 'Camila Rodriguez',
      rol: 'cliente',
    },
  }),
}));

// Mock html2canvas y jspdf
vi.mock('html2canvas', () => ({
  default: vi.fn().mockResolvedValue({
    toDataURL: vi.fn().mockReturnValue('data:image/png;base64,mockpdfdata'),
    height: 1000,
    width: 800,
  }),
}));

vi.mock('jspdf', () => {
  const MockJsPDF = vi.fn().mockImplementation(function () { return ({
    internal: { pageSize: { getWidth: () => 210, getHeight: () => 297 } },
    addImage: vi.fn(),
    save: vi.fn(),
  }); });
  return {
    default: MockJsPDF,
    jsPDF: MockJsPDF,
  };
});

// Mock IndexedDbStore
const mockIdb: Record<string, any> = {};
vi.mock('../../../lib/indexedDbStore', () => ({
  idbSet: vi.fn(async (key: string, value: any) => {
    mockIdb[key] = value;
  }),
  idbGet: vi.fn(async (key: string) => {
    return mockIdb[key] || null;
  }),
  idbUpdate: vi.fn(async (key: string, update: (previous: any) => unknown) => (mockIdb[key] = update(mockIdb[key]))),
  idbValuesWithPrefix: vi.fn(async (prefix: string) =>
    Object.entries(mockIdb).filter(([key]) => key.startsWith(prefix)).map(([, value]) => value)),
}));

const mockAthlete: Profile = {
  id: 'athlete-123',
  email: 'atleta@test.com',
  nombre: 'Camila Rodriguez',
  rol: 'cliente',
  modalidad: 'remoto',
  objetivo: 'Ganancia Muscular',
};

const mockTrainer: Profile = {
  id: 'trainer-uuid',
  email: 'coach@test.com',
  nombre: 'Coach Carlos',
  rol: 'entrenador',
};

const mockValuation: ValoracionAntropometrica = {
  id: 'val-1',
  cliente_id: 'athlete-123',
  entrenador_id: 'trainer-uuid',
  fecha: '2026-09-20',
  peso: 70,
  estatura: 175,
  edad: 26,
  metodo: 'Yuhasz',
  genero: 'femenino',
  bmr: 1550,
  tdee: 2100,
  target_calorias: 2400,
  ajuste_calorico_pct: 14.3,
  macros: {
    proteina: { gPerKg: 2.0, grams: 140, calories: 560, percentage: 23.3 },
    carbohidratos: { gPerKg: 4.0, grams: 280, calories: 1120, percentage: 46.7 },
    grasa: { gPerKg: 1.1, grams: 80, calories: 720, percentage: 30.0 },
  },
};

describe('Nutrition & Diet Planning End-to-End Suite', () => {
  beforeEach(() => {
    mockSupabaseData.remotePlan = null;
    intakeRows.clear();
    for (const key in mockIdb) delete mockIdb[key];
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders NutritionPlannerModal and inherits target calories & macros from anthropometry valuation', async () => {
    const showToast = vi.fn();
    render(
      <NutritionPlannerModal
        isOpen={true}
        onClose={vi.fn()}
        atleta={mockAthlete}
        initialValuation={mockValuation}
        trainerProfile={mockTrainer}
        showToast={showToast}
      />
    );

    // Should display athlete name in header
    expect(screen.getAllByText(/Camila Rodriguez/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/NUTRICIÓN & DIETAS/i)).toBeInTheDocument();

    // Should display target calories & protein inherited from valuation
    fireEvent.click(screen.getByRole('button', { name: /^Metas/ }));
    expect(screen.getAllByText(/2400/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/140/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/280/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/80/i).length).toBeGreaterThan(0);
  });

  it('autonomously queries valoraciones_antropometricas by fecha and populates macros when initialValuation is undefined', async () => {
    mockSupabaseData.remoteValuation = mockValuation;

    render(
      <NutritionPlannerModal
        isOpen={true}
        onClose={vi.fn()}
        atleta={mockAthlete}
        initialValuation={null}
        trainerProfile={mockTrainer}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /^Metas/ }));
    await waitFor(() => {
      expect(screen.getAllByText(/2400/i).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/140/i).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/280/i).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/80/i).length).toBeGreaterThan(0);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Herramientas' }));
    expect(screen.getByText(/Valoración Antropométrica \(2026-09-20\)/i)).toBeInTheDocument();
  });

  it('allows agile meal operations: adding Pre-Entreno meal, editing time, and deleting a meal', async () => {
    const showToast = vi.fn();
    render(
      <NutritionPlannerModal
        isOpen={true}
        onClose={vi.fn()}
        atleta={mockAthlete}
        initialValuation={mockValuation}
        trainerProfile={mockTrainer}
        showToast={showToast}
      />
    );

    // 1. Añadir comida rápida Pre-Entreno
    const addPreEntrenoBtn = screen.getByText(/\+ Pre-Entreno/i);
    fireEvent.click(addPreEntrenoBtn);

    expect(showToast).toHaveBeenCalledWith(
      expect.stringContaining('Pre-Entreno'),
      'success'
    );

    // Debe existir un input con el nombre "Pre-Entreno"
    const preEntrenoInputs = screen.getAllByDisplayValue('Pre-Entreno');
    expect(preEntrenoInputs.length).toBeGreaterThan(0);

    // 2. Modificar horario de una comida
    const timeInputs = screen.getAllByTitle(/Modificar horario de la comida/i);
    expect(timeInputs.length).toBeGreaterThan(0);

    // 3. Eliminar una comida
    const deleteButtons = screen.getAllByTitle(/Eliminar comida/i);
    expect(deleteButtons.length).toBeGreaterThan(0);
    fireEvent.click(deleteButtons[0]);

    expect(showToast).toHaveBeenCalledWith(
      expect.stringContaining('eliminada'),
      'info'
    );
  });

  it('allows day navigation and viewing meal blocks in NutritionPlannerModal', async () => {
    render(
      <NutritionPlannerModal
        isOpen={true}
        onClose={vi.fn()}
        atleta={mockAthlete}
        initialValuation={mockValuation}
        trainerProfile={mockTrainer}
      />
    );

    const lunesBtns = screen.getAllByText(/LUNES/i);
    expect(lunesBtns.length).toBeGreaterThan(0);
    const martesBtns = screen.getAllByText(/MARTES/i);
    expect(martesBtns.length).toBeGreaterThan(0);

    fireEvent.click(martesBtns[0]);

    // Default meals (Desayuno, Almuerzo, etc.) each have an add food button
    expect(screen.getAllByText(/Agregar Alimento/i).length).toBeGreaterThan(0);
  });

  it('allows saving plan to Supabase and IndexedDB', async () => {
    const showToast = vi.fn();
    render(
      <NutritionPlannerModal
        isOpen={true}
        onClose={vi.fn()}
        atleta={mockAthlete}
        initialValuation={mockValuation}
        trainerProfile={mockTrainer}
        showToast={showToast}
      />
    );

    const saveButton = screen.getByText(/GUARDAR PLAN\b/i);
    await waitFor(() => expect(saveButton).toBeEnabled());
    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith(
        expect.stringContaining('guardado exitosamente'),
        'success'
      );
    });

    const { idbSet } = await import('../../../lib/indexedDbStore');
    expect(idbSet).toHaveBeenCalled();
  });

  it('renders AnthropometryModal with "DISEÑAR PLAN CON ESTOS MACROS" button and triggers callback', async () => {
    const onOpenNutritionPlan = vi.fn();

    render(
      <AnthropometryModal
        isOpen={true}
        onClose={vi.fn()}
        atleta={mockAthlete}
        trainerProfile={mockTrainer}
        showToast={vi.fn()}
        onOpenNutritionPlan={onOpenNutritionPlan}
      />
    );

    const nutritionAction = /diseñar plan con estos macros/i;
    expect(screen.queryByRole('button', { name: nutritionAction })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('PESO (KG)', { exact: true }), { target: { value: '72' } });
    fireEvent.change(screen.getByLabelText('ESTATURA (CM)', { exact: true }), { target: { value: '170' } });
    fireEvent.change(screen.getByLabelText('EDAD', { exact: true }), { target: { value: '30' } });
    const planButton = screen.getByRole('button', { name: nutritionAction });

    fireEvent.click(planButton);

    expect(onOpenNutritionPlan).toHaveBeenCalledWith(
      mockAthlete,
      expect.objectContaining({
        peso: 72,
        estatura: 170,
        edad: 30,
        target_calorias: expect.any(Number),
      })
    );
  });

  it('recupera la cantidad real sin red, la sincroniza y el entrenador la ve aunque cambie el plan', async () => {
    const defaultMeal: Meal = {
      id: 'meal-1',
      nombre: 'Desayuno Proteico',
      horario: '08:00',
      orden: 1,
      foods: [
        {
          id: 'item-1',
          foodId: 'avena-hojuelas',
          nombre: 'Avena en hojuelas',
          grupo: 'Cereales y Tubérculos' as FoodGroup,
          cantidad: 80,
          cantidadBase: 100,
          unidad: 'g',
          proteina: 10.4,
          carbohidratos: 53.6,
          grasa: 5.6,
          calorias: 304,
          completado: true,
        },
      ],
    };

    const buildDay = (key: any, label: string): NutritionDay => ({
      id: `day-${key}`,
      diaSemana: key,
      nombre: label,
      meals: [defaultMeal],
    });

    const planWithFood: NutritionPlan = {
      id: 'plan-xyz',
      cliente_id: 'athlete-123',
      entrenador_id: 'trainer-uuid',
      activo: true,
      modo: 'semanal',
      nombre: 'Plan Ganancia Muscular',
      objetivo: 'Ganancia Muscular',
      target_calorias: 2400,
      target_proteina_g: 140,
      target_carbohidratos_g: 280,
      target_grasa_g: 80,
      ajuste_calorico_pct: 10,
      datos_plan: {
        modo: 'semanal',
        vigenciaDias: 30,
        equivalencias: { 'avena en hojuelas': [{
          foodId: 'tostada', nombre: 'Tostada integral', grupo: 'Cereales y Tubérculos',
          cantidad: 4, unidad: 'u', calorias: 120, proteina: 4, carbohidratos: 22, grasa: 2,
          deltaCaloriasPct: 0, activo: true,
        }] },
        days: {
          lunes: buildDay('lunes', 'Lunes'),
          martes: buildDay('martes', 'Martes'),
          miercoles: buildDay('miercoles', 'Miércoles'),
          jueves: buildDay('jueves', 'Jueves'),
          viernes: buildDay('viernes', 'Viernes'),
          sabado: buildDay('sabado', 'Sábado'),
          domingo: buildDay('domingo', 'Domingo'),
        },
      },
    };

    mockSupabaseData.remotePlan = planWithFood;

    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const athlete = render(<AthleteNutritionCard clienteId="athlete-123" />);

    await waitFor(() => {
      expect(screen.getByText(/MI DIETA/i)).toBeInTheDocument();
      expect(screen.getAllByText(/Plan Ganancia Muscular/i).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/Avena en hojuelas/i).length).toBeGreaterThan(0);
    });

    const journal = () => within(screen.getByRole('region', { name: 'Consumo registrado' }));
    expect(await journal().findByText('Sin consumo registrado.')).toBeInTheDocument();
    await waitFor(() => expect(mockIdb['nutrition_plan_athlete-123']).toBeTruthy());
    online.mockReturnValue(false);
    fireEvent.click(screen.getByRole('button', { name: 'Sustituir Avena en hojuelas' }));
    fireEvent.click(screen.getByRole('button', { name: /Usar este reemplazo/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Registrar consumo de Tostada integral' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Registrar consumo' }));
    fireEvent.change(dialog.getByLabelText(/Cantidad consumida/), { target: { value: '2' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Guardar consumo' }));
    expect(await journal().findByText('Desayuno Proteico · 2 u')).toBeInTheDocument();
    expect(journal().getAllByText(/60 kcal/).length).toBeGreaterThan(0);
    expect(journal().getAllByText(/Pendiente de sincronizar/).length).toBeGreaterThan(0);
    expect(screen.getByRole('region', { name: 'Planeado' })).toHaveTextContent('304 kcal');
    expect(intakeRows.size).toBe(0);
    athlete.unmount();

    const reopened = render(<AthleteNutritionCard clienteId="athlete-123" />);
    expect(await screen.findByText('Desayuno Proteico · 2 u')).toBeInTheDocument();
    fireEvent.change(journal().getByLabelText('Fecha de consumo'), { target: { value: intakeDateOffset(intakeDateKey(), -7) } });
    expect(await journal().findByText('Sin consumo registrado.')).toBeInTheDocument();
    fireEvent.change(journal().getByLabelText('Fecha de consumo'), { target: { value: intakeDateKey() } });
    online.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    await waitFor(() => expect(intakeRows.size).toBe(1));
    await waitFor(() => expect(journal().queryByText(/Pendiente de sincronizar/)).toBeNull());
    reopened.unmount();

    render(<TrainerNutritionIntakeModal athleteId="athlete-123" athleteName="Atleta" onClose={vi.fn()} />);
    const coach = within(screen.getByRole('dialog', { name: 'Consumo semanal' }));
    const dateLabel = formatIntakeDate(intakeDateKey());
    const day = () => within(coach.getByRole('region', { name: dateLabel }));
    await coach.findByRole('region', { name: dateLabel });
    expect(day().getByRole('group', { name: /^Planeado$/ })).toHaveTextContent('304 kcal');
    expect(day().getByRole('group', { name: /^Registrado$/ })).toHaveTextContent('60 kcal');
    expect(day().getByText('Sustitución · Tostada integral')).toBeInTheDocument();
    expect(day().getByText('Registrado · 2 u · Tostada integral')).toBeInTheDocument();

    planWithFood.datos_plan.days = {};
    fireEvent.click(coach.getByRole('button', { name: 'Actualizar' }));
    expect(await coach.findByText('Solo lo planeado que quedó guardado con los registros.')).toBeVisible();
    expect(day().getByText('Planeado · 80 g · Avena en hojuelas')).toBeInTheDocument();
    expect(day().getByText('Registrado · 2 u · Tostada integral')).toBeInTheDocument();
  });
});
