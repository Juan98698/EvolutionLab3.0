// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readFoodLabelWithAi } from '../../../lib/foodLabelAi';

vi.mock('../../../lib/foodLabelAi', () => ({ readFoodLabelWithAi: vi.fn() }));
vi.mock('../../../lib/supabaseClient', () => ({ supabase: {} }));
vi.mock('../../../lib/sharedFoodCatalog', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../lib/sharedFoodCatalog')>(),
  publishSharedFood: vi.fn(),
}));

const serving = { cantidad_base: '30', unidad: 'gr' as const };
const values = { cantidad_base: '100', unidad: 'gr' as const, calorias: '42', proteina: '8.8', carbohidratos: '2', grasa: '0' };
const portions = { ...values, ...serving, calorias: '13', proteina: '2.6', carbohidratos: '0.6' };
const reading = { serving, values, multipleColumns: true, columns: [
  { label: 'Por 100 g', values }, { label: 'Por porción (30 g)', values: portions },
] };

beforeEach(() => {
  vi.stubEnv('VITE_NUTRITION_LABEL_AI', 'true');
  vi.stubGlobal('navigator', Object.create(navigator, { onLine: { value: true } }));
  vi.resetModules();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.mocked(readFoodLabelWithAi).mockReset();
});

async function takePhoto() {
  const { default: SharedFoodCapture } = await import('../SharedFoodCapture');
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(<SharedFoodCapture initialBarcode="7701101361344" initialMode="label" library={[]}
    sharedCatalog savingToLibrary={false} onBack={vi.fn()} onSelect={vi.fn()} onSave={onSave} />);
  fireEvent.change(screen.getByLabelText('Nombre del producto'), { target: { value: 'Alimento de prueba' } });
  fireEvent.change(screen.getByLabelText('Foto de la tabla nutricional'), {
    target: { files: [new File(['foto'], 'foto.jpg', { type: 'image/jpeg' })] },
  });
  return onSave;
}

it('valida desde la primera foto, preselecciona la base y permite guardar sin marcar una casilla', async () => {
  vi.mocked(readFoodLabelWithAi).mockResolvedValueOnce({ reading, autoAccept: true });
  const onSave = await takePhoto();
  await screen.findByText('Tabla leída y validada automáticamente.');

  expect(screen.getByLabelText('Cantidad de referencia')).toHaveValue('100');
  expect(screen.getByLabelText('Tamaño de porción')).toHaveValue('30');
  expect(screen.queryByRole('checkbox', { name: /Revisé los valores/ })).toBeNull();
  expect(screen.getByRole('radio', { name: 'Por 100 g' })).toBeChecked();
  fireEvent.click(screen.getByRole('radio', { name: 'Por porción (30 g)' }));
  const save = screen.getByRole('button', { name: 'Guardar en mi biblioteca' });
  fireEvent.click(save);
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
    cantidadBase: 30, cantidadPorcion: 30, caloriasBase: 13, proteinaBase: 2.6,
  }), true));

  fireEvent.change(screen.getByLabelText('Proteína (g)'), { target: { value: '26' } });
  expect(screen.getByRole('checkbox', { name: /Revisé los valores/ })).not.toBeChecked();
  expect(save).toBeDisabled();
  expect(readFoodLabelWithAi).toHaveBeenCalledTimes(1);
});

it('mantiene en blanco las cifras cuando el servidor no pudo corroborarlas', async () => {
  vi.mocked(readFoodLabelWithAi).mockResolvedValueOnce({ reading: null, autoAccept: false });
  const onSave = await takePhoto();
  await screen.findByText(/No pude confirmar las cifras/);

  expect(screen.getByLabelText('Calorías (kcal)')).toHaveValue('');
  expect(screen.getByLabelText('Tamaño de porción')).toHaveValue('');
  expect(screen.getByRole('button', { name: 'Guardar en mi biblioteca' })).toBeDisabled();
  expect(onSave).not.toHaveBeenCalled();
});

it('precarga la columna legible y exige revisar la lectura parcial de Gemini', async () => {
  const partial = { ...portions, proteina: undefined };
  vi.mocked(readFoodLabelWithAi).mockResolvedValueOnce({
    reading: { ...reading, values: partial, columns: [reading.columns[0], { label: 'Por porción (30 g)', values: partial }] },
    autoAccept: false,
  });
  const onSave = await takePhoto();
  await screen.findByText('Revisa las cifras sugeridas y completa los campos que falten.');

  expect(screen.getByRole('radio', { name: 'Por porción (30 g)' })).toBeChecked();
  expect(screen.getByLabelText('Cantidad de referencia')).toHaveValue('30');
  expect(screen.getByLabelText('Calorías (kcal)')).toHaveValue('13');
  expect(screen.getByLabelText('Proteína (g)')).toHaveValue('');
  expect(screen.getByRole('checkbox', { name: /Revisé los valores/ })).not.toBeChecked();
  expect(screen.getByRole('button', { name: 'Guardar en mi biblioteca' })).toBeDisabled();
  expect(onSave).not.toHaveBeenCalled();
});

it('permite escribir los valores mientras la lectura cancelada sigue pendiente', async () => {
  let finishReading!: (value: Awaited<ReturnType<typeof readFoodLabelWithAi>>) => void;
  vi.mocked(readFoodLabelWithAi).mockImplementationOnce(() => new Promise(resolve => { finishReading = resolve; }));
  await takePhoto();
  await waitFor(() => expect(readFoodLabelWithAi).toHaveBeenCalledTimes(1));
  const signal = vi.mocked(readFoodLabelWithAi).mock.calls[0][1];

  fireEvent.click(screen.getByRole('button', { name: 'Ingresar valores manualmente' }));
  expect(signal.aborted).toBe(true);
  const calories = screen.getByLabelText('Calorías (kcal)');
  fireEvent.change(calories, { target: { value: '120' } });

  await act(async () => finishReading({ reading, autoAccept: true }));
  expect(calories).toHaveValue('120');
  expect(screen.getByRole('checkbox', { name: /Revisé los valores/ })).not.toBeChecked();
});
