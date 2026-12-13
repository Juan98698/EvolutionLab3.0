// @vitest-environment happy-dom
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import AnthropometryModal from '../AnthropometryModal';
import { Profile } from '../../../../types/database.types';
import html2canvas from 'html2canvas';

const { readLatestValuation, insertValuation } = vi.hoisted(() => ({
  readLatestValuation: vi.fn().mockResolvedValue({ data: null, error: null }),
  insertValuation: vi.fn().mockResolvedValue({ error: null }),
}));

// Mock Supabase
vi.mock('../../../../lib/supabaseClient', () => {
  const mockQuery = () => {
    const obj: any = {};
    obj.select = vi.fn().mockReturnValue(obj);
    obj.eq = vi.fn().mockReturnValue(obj);
    obj.order = vi.fn().mockReturnValue(obj);
    obj.limit = vi.fn().mockReturnValue(obj);
    obj.maybeSingle = readLatestValuation;
    obj.update = vi.fn().mockReturnValue(obj);
    obj.insert = insertValuation;
    obj.then = (resolve: any) => Promise.resolve({ data: null, error: null }).then(resolve);
    return obj;
  };

  return {
    supabase: {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'trainer-1' } } }),
      },
      from: vi.fn(() => mockQuery()),
    },
  };
});

// Mock html2canvas y jspdf
vi.mock('html2canvas', () => ({
  default: vi.fn().mockResolvedValue({
    toDataURL: vi.fn().mockReturnValue('data:image/png;base64,12345'),
    height: 1000,
    width: 800,
  }),
}));

vi.mock('jspdf', () => ({
  jsPDF: vi.fn().mockImplementation(function () { return ({
    internal: { pageSize: { getWidth: () => 210, getHeight: () => 297 } },
    addImage: vi.fn(),
    addPage: vi.fn(),
    save: vi.fn(),
  }); }),
}));

const mockAthlete: Profile = {
  id: 'athlete-1',
  email: 'atleta@test.com',
  nombre: 'Veronika Echeverri',
  rol: 'cliente',
  modalidad: 'remoto',
  objetivo: 'Recomposición Corporal',
};

const mockTrainer: Profile = {
  id: 'trainer-1',
  email: 'trainer@test.com',
  nombre: 'Entrenador Pro',
  rol: 'entrenador',
  marca: {
    nombre_display: 'EVOLUTION LAB FITNESS',
    eslogan: 'Ciencia del Deporte',
    color_primario: '#00d4ff',
    color_secundario: '#1e293b',
    tipografia: 'Orbitron',
  },
};

function enterBasicMeasurements() {
  for (const [name, value] of [['PESO (KG)', '70'], ['ESTATURA (CM)', '170'], ['EDAD', '30']]) {
    fireEvent.change(screen.getByLabelText(name, { exact: true }), { target: { value } });
  }
}

describe('AnthropometryModal Component', () => {
  afterEach(() => cleanup());
  it('renderiza correctamente cuando isOpen es true', () => {
    render(
      <AnthropometryModal
        isOpen={true}
        onClose={vi.fn()}
        atleta={mockAthlete}
        trainerProfile={mockTrainer}
        showToast={vi.fn()}
      />
    );

    expect(screen.getByText(/VALORACIÓN ANTROPOMÉTRICA & MACROS/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Veronika Echeverri/i)[0]).toBeInTheDocument();
    for (const input of screen.getAllByRole('spinbutton')) expect(input).toHaveValue(null);
    expect(screen.getByRole('button', { name: /guardar valoración/i })).toBeDisabled();
  });

  it('permite cambiar de método antropométrico en el desplegable', () => {
    render(
      <AnthropometryModal
        isOpen={true}
        onClose={vi.fn()}
        atleta={mockAthlete}
        trainerProfile={mockTrainer}
        showToast={vi.fn()}
      />
    );

    const select = screen.getAllByRole('combobox')[0];
    expect(select).toHaveValue('Yuhasz');

    fireEvent.change(select, { target: { value: 'ISAK' } });
    expect(select).toHaveValue('ISAK');
    expect(select).toHaveDisplayValue('Perfil ampliado — Carter (6 pliegues)');

    // Al seleccionar ISAK debe mostrar los campos avanzados (Estatura sentado)
    expect(screen.getAllByText(/ESTATURA SENTADO/i)[0]).toBeInTheDocument();
  });

  it('navega entre las pestañas (Medidas, Macros, Resultados)', () => {
    render(
      <AnthropometryModal
        isOpen={true}
        onClose={vi.fn()}
        atleta={mockAthlete}
        trainerProfile={mockTrainer}
        showToast={vi.fn()}
      />
    );

    enterBasicMeasurements();
    const btnMacros = screen.getAllByText(/2. BALANCE Y MACROS/i)[0];
    fireEvent.click(btnMacros);
    expect(screen.getAllByText(/BMR \(Gasto Basal\)/i)[0]).toBeInTheDocument();

    const btnResultados = screen.getAllByText(/3. RESULTADOS & SOMATOCARTA/i)[0];
    fireEvent.click(btnResultados);
    expect(screen.getByText(/Somatocarta pendiente. Completa los pliegues/i)).toBeInTheDocument();
  });

  it('guarda la valoración exitosamente manteniendo el modal abierto sin llamar a onClose', async () => {
    const mockOnClose = vi.fn();
    const mockShowToast = vi.fn();

    render(
      <AnthropometryModal
        isOpen={true}
        onClose={mockOnClose}
        atleta={mockAthlete}
        trainerProfile={mockTrainer}
        showToast={mockShowToast}
      />
    );

    enterBasicMeasurements();
    const saveButtons = screen.getAllByText(/💾 GUARDAR VALORACIÓN/i);
    const btnSave = saveButtons[saveButtons.length - 1];
    fireEvent.click(btnSave);

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith(expect.stringContaining('guardada exitosamente'), 'success');
    });

    expect(mockOnClose).not.toHaveBeenCalled();
    expect(insertValuation).toHaveBeenLastCalledWith([expect.objectContaining({
      peso: 70, estatura: 170, edad: 30, pliegues: {}, perimetros: {}, diametros: {},
    })]);
  });

  it('solo reutiliza las medidas previas por acción del entrenador y solicita la muñeca biestiloidea', async () => {
    readLatestValuation.mockResolvedValueOnce({ data: {
      cliente_id: mockAthlete.id, fecha: '2026-12-10', metodo: 'ISAK', peso: 66, estatura: 169, edad: 29,
      diametros: { codo: 6.8, rodilla: 9.5, anteroposterior: 20 },
    }, error: null });
    render(<AnthropometryModal isOpen atleta={mockAthlete} trainerProfile={mockTrainer} onClose={vi.fn()} showToast={vi.fn()} />);
    const previous = await screen.findByRole('button', { name: /cargar última valoración/i });
    expect(screen.getByLabelText('PESO (KG)', { exact: true })).toHaveValue(null);
    fireEvent.click(previous);
    expect(screen.getByLabelText('PESO (KG)', { exact: true })).toHaveValue(66);
    expect(screen.getByLabelText(/rodilla/i)).toHaveValue(9.5);
    expect(screen.getByLabelText(/muñeca/i)).toHaveValue(null);
  });

  it('usa el mismo valor óseo en resultados y en las páginas que se exportan', async () => {
    const showToast = vi.fn();
    render(<AnthropometryModal isOpen atleta={mockAthlete} trainerProfile={mockTrainer} onClose={vi.fn()} showToast={showToast} />);
    enterBasicMeasurements();
    fireEvent.change(screen.getByLabelText(/rodilla/i), { target: { value: '9.5' } });
    fireEvent.change(screen.getByLabelText('Codo', { exact: true }), { target: { value: '6.8' } });
    fireEvent.change(screen.getByLabelText(/muñeca/i), { target: { value: '6.5' } });
    fireEvent.click(screen.getByRole('button', { name: /^3\. resultados/i }));

    const report = document.getElementById('anthropometry-pdf-report')!;
    expect(screen.getAllByText('12.24 kg (17.5%)')).toHaveLength(2);
    expect(within(report).getByRole('row', { name: /muñeca.*6.5 cm/i })).toBeInTheDocument();
    expect(within(report).getByRole('row', { name: /rodilla.*9.5 cm/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /descargar pdf/i }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.stringContaining('PDF de 3 páginas'), 'success'));
    expect(vi.mocked(html2canvas).mock.calls.map(([page]) => page.id)).toEqual([
      'anthropometry-pdf-page-1', 'anthropometry-pdf-page-2', 'anthropometry-pdf-page-3',
    ]);
  });
});
