import type { NutritionPlan } from '../types/nutrition.types';
import {
  getIntakePlanDay, intakeDateKey, intakePortion, intakeSlot, intakeWeekday, isIntakeSubstitution,
  totalIntakePortions, type IntakeData, type IntakePortion, type IntakeRecord,
} from './nutritionIntake';

interface WeeklyIntakePortion {
  key: string;
  meal: string;
  planned: IntakePortion;
  intake?: IntakeData;
}

function matchesPrescription(portion: WeeklyIntakePortion | undefined, recorded: IntakeData) {
  if (!portion || portion.meal !== recorded.comida) return false;
  const { planned } = portion;
  const before = recorded.planeado;
  return planned.nombre === before.nombre && String(planned.foodId) === String(before.foodId)
    && planned.cantidad === before.cantidad && planned.unidad === before.unidad
    && planned.calorias === before.calorias && planned.proteina === before.proteina
    && planned.carbohidratos === before.carbohidratos && planned.grasa === before.grasa;
}

export function buildNutritionIntakeDay(date: string, today: string, plan: NutritionPlan | null, records: IntakeRecord[]) {
  const revision = new Date(plan?.updated_at ?? plan?.created_at ?? '');
  const since = Number.isFinite(revision.getTime()) ? intakeDateKey(revision) : today;
  const plannedDay = date >= since ? getIntakePlanDay(plan, intakeWeekday(date)) : undefined;
  const current = new Map<string, WeeklyIntakePortion>();
  for (const meal of plannedDay?.meals ?? []) {
    for (const food of meal.foods) {
      if (food.cantidad <= 0) continue;
      const key = intakeSlot(meal.id, food.id);
      current.set(key, { key, meal: meal.nombre, planned: intakePortion(food) });
    }
  }

  const historical = new Map<string, WeeklyIntakePortion & { intake: IntakeData }>();
  for (const record of records) {
    if (record.fecha !== date || !record.datos) continue;
    historical.set(record.clave, {
      key: record.clave, meal: record.datos.comida, planned: record.datos.planeado, intake: record.datos,
    });
  }

  // Only combine a full menu with the journal when its saved prescriptions still match.
  const savedPortions = [...historical.values()];
  const hasFullPlan = Boolean(plannedDay) && savedPortions.every(
    ({ key, intake }) => matchesPrescription(current.get(key), intake),
  );
  const portions = hasFullPlan
    ? [...current.values()].map(portion => historical.get(portion.key) ?? portion)
    : savedPortions;
  const recorded = savedPortions.map(row => row.intake);

  return {
    portions,
    hasFullPlan,
    planned: totalIntakePortions(portions.map(row => row.planned)),
    consumed: totalIntakePortions(recorded.map(row => row.consumido)),
    recordedCount: recorded.length,
    missingCount: hasFullPlan ? portions.length - recorded.length : 0,
    substitutions: recorded.filter(isIntakeSubstitution).length,
    onlyZeroReported: recorded.length > 0 && recorded.every(row => row.consumido.cantidad === 0),
  };
}
