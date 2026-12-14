import type { DayOfWeek, NutritionTotals } from '../types/nutrition.types';

export type IntakePortion = NutritionTotals & { foodId?: string | number; nombre: string; cantidad: number; unidad: string };

export interface IntakeData {
  comida: string;
  planeado: IntakePortion;
  referencia: IntakePortion;
  consumido: IntakePortion;
}

export interface IntakeTarget {
  fecha: string;
  clave: string;
  datos: IntakeData;
  registrado: boolean;
}

export interface IntakeRecord {
  cliente_id: string;
  fecha: string;
  clave: string;
  datos: IntakeData | null;
  modificado_at: string;
  operacion: string;
}

const dayKeys: DayOfWeek[] = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];

export function intakeDateKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function fromDateKey(date: string) {
  return new Date(`${date}T12:00:00`);
}

export function intakeWeekday(date: string) {
  return dayKeys[fromDateKey(date).getDay()];
}

export function intakeDateOffset(date: string, days: number) {
  const local = fromDateKey(date);
  local.setDate(local.getDate() + days);
  return intakeDateKey(local);
}

export function intakeWeekStart(date: string) {
  return intakeDateOffset(date, -((fromDateKey(date).getDay() + 6) % 7));
}

export const formatIntakeDate = (date: string) =>
  new Intl.DateTimeFormat('es-CO', { dateStyle: 'full' }).format(fromDateKey(date));

export const intakeSlot = (mealId: string, foodId: string) => JSON.stringify([mealId, foodId]);

export function intakePortion({ foodId, nombre, cantidad, unidad, calorias, proteina, carbohidratos, grasa }: IntakePortion): IntakePortion {
  return { foodId, nombre, cantidad, unidad, calorias, proteina, carbohidratos, grasa };
}

export function scaleIntake(portion: IntakePortion, cantidad: number): IntakePortion {
  const ratio = cantidad / portion.cantidad;
  const round = (value: number) => Math.round(value * ratio * 100) / 100;
  return { ...portion, cantidad, calorias: round(portion.calorias), proteina: round(portion.proteina),
    carbohidratos: round(portion.carbohidratos), grasa: round(portion.grasa) };
}

export function totalIntake(records: IntakeRecord[]): NutritionTotals {
  const totals = { calorias: 0, proteina: 0, carbohidratos: 0, grasa: 0 };
  for (const { datos } of records) {
    if (!datos) continue;
    for (const metric of Object.keys(totals) as (keyof NutritionTotals)[]) totals[metric] += datos.consumido[metric];
  }
  return totals;
}
