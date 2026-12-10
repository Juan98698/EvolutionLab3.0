import { describe, expect, it } from 'vitest';
import type { MealFoodItem } from '../../types/nutrition.types';
import { createPlanFromValuation } from '../nutritionEngine';
import { mergeNutritionPlans } from '../nutritionPlanSync';

function diet() {
  return { ...createPlanFromValuation('athlete'), id: 'active-diet' };
}

describe('Ediciones de nutrición desde dos dispositivos', () => {
  it('combina cambios de campos distintos en la misma comida', () => {
    const base = diet();
    const local = structuredClone(base);
    const remote = structuredClone(base);
    local.datos_plan.days.lunes.meals[0].nombre = 'Desayuno en casa';
    remote.datos_plan.days.lunes.meals[0].horario = '09:00';
    const result = mergeNutritionPlans(base, local, remote);
    expect(result.conflicts).toEqual([]);
    expect(result.plan.datos_plan.days.lunes.meals[0]).toMatchObject({ nombre: 'Desayuno en casa', horario: '09:00' });
  });

  it('ofrece ambas versiones y conserva los cambios independientes al resolver', () => {
    const base = diet();
    const local = structuredClone(base);
    const remote = structuredClone(base);
    local.recomendaciones = 'Cambio local';
    local.datos_plan.days.lunes.meals[0].nombre = 'Nombre local';
    remote.datos_plan.days.lunes.meals[0].nombre = 'Nombre remoto';
    remote.datos_plan.days.martes.meals[0].horario = '07:30';
    const [conflict] = mergeNutritionPlans(base, local, remote).conflicts;
    expect(conflict).toMatchObject({ local: 'Nombre local', remote: 'Nombre remoto' });
    const resolved = mergeNutritionPlans(base, local, remote, { [conflict.key]: 'local' });
    expect(resolved.plan.recomendaciones).toBe('Cambio local');
    expect(resolved.plan.datos_plan.days.lunes.meals[0].nombre).toBe('Nombre local');
    expect(resolved.plan.datos_plan.days.martes.meals[0].horario).toBe('07:30');
    expect(mergeNutritionPlans(undefined, local, remote).conflicts[0].label).toBe('Dieta completa');
  });

  it('conserva el consumo del atleta y mantiene unidos la cantidad y los nutrientes', () => {
    const base = diet();
    const food: MealFoodItem = {
      id: 'item-1', foodId: 'arroz', nombre: 'Arroz', grupo: 'Cereales y Tubérculos', unidad: 'gr',
      cantidad: 100, cantidadBase: 100, calorias: 120, proteina: 3, carbohidratos: 27, grasa: 0,
    };
    base.datos_plan.days.lunes.meals[0].foods = [food];
    const local = structuredClone(base);
    const remote = structuredClone(base);
    local.datos_plan.days.lunes.meals[0].foods[0] = { ...food, cantidad: 200, calorias: 240, proteina: 6, carbohidratos: 54 };
    remote.datos_plan.days.lunes.meals[0].foods[0].completado = true;
    const result = mergeNutritionPlans(base, local, remote);
    expect(result.conflicts).toEqual([]);
    expect(result.plan.datos_plan.days.lunes.meals[0].foods[0]).toMatchObject({ cantidad: 200, calorias: 240, completado: true });
  });
});
