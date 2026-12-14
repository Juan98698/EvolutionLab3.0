import type { Dispatch, SetStateAction } from 'react';
import {
  changeMealFoodMeasure, normalizeFoodSearchText, recalculateFoodItemMacros, sortMealsChronologically,
} from '../../lib/nutritionEngine';
import type { FoodMeasurement } from '../../lib/foodUnitPortion';
import type { DayOfWeek, Meal, MealFoodItem, NutritionPlan } from '../../types/nutrition.types';

function suggestedMealTime(name: string) {
  const normalized = normalizeFoodSearchText(name);
  if (normalized.includes('desayuno')) return '08:00';
  if (/media manana|almuerzo 1|snack matutino/.test(normalized)) return '10:30';
  if (/almuerzo|comida/.test(normalized)) return '13:30';
  if (normalized.includes('pre')) return '16:00';
  if (/merienda|media tarde/.test(normalized)) return '17:00';
  if (normalized.includes('post')) return '18:30';
  if (normalized.includes('cena')) return '20:30';
  if (/nocturno|recena/.test(normalized)) return '22:30';
  return /colacion|snack/.test(normalized) ? '11:00' : '12:00';
}

export function useNutritionMealEditor(
  plan: NutritionPlan, setPlan: Dispatch<SetStateAction<NutritionPlan>>, dayKey: DayOfWeek,
  showToast?: (message: string, type: 'success' | 'error' | 'info') => void,
) {
  const updateDay = (transform: (meals: Meal[]) => Meal[]) => {
    setPlan(previous => {
      const day = previous.datos_plan.days[dayKey];
      if (!day) return previous;
      const meals = transform(day.meals);
      if (meals === day.meals) return previous;
      return { ...previous, datos_plan: {
        ...previous.datos_plan, days: { ...previous.datos_plan.days, [dayKey]: { ...day, meals } },
      } };
    });
  };

  const updateMeal = (index: number, transform: (meal: Meal) => Meal) => {
    updateDay(meals => {
      const meal = meals[index];
      if (!meal) return meals;
      const next = [...meals];
      next[index] = transform(meal);
      return next;
    });
  };

  const handleDeleteMeal = (index: number) => {
    const meal = plan.datos_plan.days[dayKey]?.meals[index];
    if (!meal) return;
    if (meal.foods.length && !window.confirm(
      `¿Eliminar «${meal.nombre}»? Se eliminarán ${meal.foods.length} alimento(s) de esta comida.`,
    )) return;
    updateDay(meals => meals.filter((_, i) => i !== index));
    showToast?.(`Comida «${meal.nombre}» eliminada`, 'info');
  };

  const handleAddMeal = (nombre: string) => {
    const horario = suggestedMealTime(nombre);
    const id = 'm_' + Date.now().toString(36) + Math.random().toString(36).substring(2, 6);
    updateDay(meals => sortMealsChronologically([...meals, { id, nombre, horario, orden: meals.length + 1, foods: [] }]));
    showToast?.(`Comida «${nombre}» agregada`, 'success');
  };

  const handleSortMealsByTime = () => {
    updateDay(meals => meals.length > 1 ? sortMealsChronologically(meals) : meals);
    showToast?.('Comidas ordenadas cronológicamente', 'info');
  };

  const handleAddFoodToMeal = (index: number, food: MealFoodItem) =>
    updateMeal(index, meal => ({ ...meal, foods: [...meal.foods, food] }));

  const handleRemoveFoodFromMeal = (index: number, foodIndex: number) =>
    updateMeal(index, meal => ({ ...meal, foods: meal.foods.filter((_, i) => i !== foodIndex) }));

  const handleUpdateFoodQuantity = (index: number, foodIndex: number, change: number | FoodMeasurement) => {
    updateMeal(index, meal => {
      const food = meal.foods[foodIndex];
      if (!food) return meal;
      const foods = [...meal.foods];
      foods[foodIndex] = typeof change === 'number'
        ? recalculateFoodItemMacros(food, change)
        : changeMealFoodMeasure(food, change);
      return { ...meal, foods };
    });
  };

  return {
    handleAddMeal, handleDeleteMeal, handleSortMealsByTime, handleAddFoodToMeal, handleRemoveFoodFromMeal, handleUpdateFoodQuantity,
    handleUpdateMealName: (index: number, nombre: string) => updateMeal(index, meal => ({ ...meal, nombre })),
    handleUpdateMealTime: (index: number, horario: string) => updateMeal(index, meal => ({ ...meal, horario })),
  };
}
