import type { Dispatch, SetStateAction } from 'react';
import { healPlanFoodItems, recalculateFoodItemMacros } from '../../lib/nutritionEngine';
import type { DayOfWeek, Meal, MealTemplate, NutritionPlan, NutritionTemplate } from '../../types/nutrition.types';
import { LoadNutritionTemplateModal } from './LoadNutritionTemplateModal';
import { SaveNutritionTemplateModal } from './SaveNutritionTemplateModal';
import { LoadMealTemplateModal, SaveMealTemplateModal } from './MealTemplateModals';

export type NutritionTemplateAction =
  | { kind: 'save-diet' | 'load-diet' }
  | { kind: 'save-meal'; meal: Meal }
  | { kind: 'load-meal'; mealIndex: number };

interface Props {
  action: NutritionTemplateAction;
  activeDayKey: DayOfWeek;
  plan: NutritionPlan;
  setPlan: Dispatch<SetStateAction<NutritionPlan>>;
  trainerId: string;
  onClose: () => void;
  showToast?: (message: string, type: 'success' | 'error' | 'info') => void;
}

export default function NutritionPlannerTemplateDialogs({ action, activeDayKey, plan, setPlan, trainerId, onClose, showToast }: Props) {
  const loadDiet = (template: NutritionTemplate) => {
    const days = structuredClone(template.datos_plan.days);
    for (const day of Object.values(days)) {
      if (!Array.isArray(day?.meals)) continue;
      day.meals = day.meals.map((meal, mealIndex) => ({
        ...meal,
        id: `m_${Date.now()}_${mealIndex}_${Math.random().toString(36).substring(2, 6)}`,
        foods: (meal.foods || []).map((food, foodIndex) => ({
          ...food,
          id: `food_${Date.now()}_${mealIndex}_${foodIndex}_${Math.random().toString(36).substring(2, 6)}`,
        })),
      }));
    }
    setPlan(previous => healPlanFoodItems({
      ...previous,
      target_calorias: previous.target_calorias > 0 ? previous.target_calorias : template.target_calorias ?? 0,
      target_proteina_g: previous.target_proteina_g > 0 ? previous.target_proteina_g : template.target_proteina_g ?? 0,
      target_carbohidratos_g: previous.target_carbohidratos_g > 0 ? previous.target_carbohidratos_g : template.target_carbohidratos_g ?? 0,
      target_grasa_g: previous.target_grasa_g > 0 ? previous.target_grasa_g : template.target_grasa_g ?? 0,
      objetivo: template.objetivo || previous.objetivo,
      datos_plan: { ...previous.datos_plan, days },
    }));
    onClose();
    showToast?.(`✅ Plantilla «${template.nombre}» cargada. Es 100% editable para este atleta.`, 'success');
  };

  const loadMeal = (index: number, template: MealTemplate, mode: 'replace' | 'append') => {
    const foods = template.foods.map((food, foodIndex) => ({
      ...recalculateFoodItemMacros(food, food.cantidad),
      id: `food_${Date.now()}_${index}_${foodIndex}_${Math.random().toString(36).substring(2, 6)}`,
    }));
    setPlan(previous => {
      const day = previous.datos_plan.days[activeDayKey];
      const meal = day?.meals[index];
      if (!meal) return previous;
      const meals = [...day.meals];
      meals[index] = { ...meal,
        nombre: mode === 'replace' && template.nombre ? template.nombre : meal.nombre,
        foods: mode === 'replace' ? foods : [...meal.foods, ...foods],
      };
      return { ...previous, datos_plan: {
        ...previous.datos_plan, days: { ...previous.datos_plan.days, [activeDayKey]: { ...day, meals } },
      } };
    });
    onClose();
    showToast?.(`✅ Receta «${template.nombre}» agregada a la comida.`, 'success');
  };

  const common = { isOpen: true, trainerId, onClose, showToast };
  switch (action.kind) {
    case 'save-diet':
      return <SaveNutritionTemplateModal {...common} currentPlan={plan} onSaveSuccess={template => {
        onClose();
        showToast?.(`Plantilla «${template.nombre}» guardada exitosamente.`, 'success');
      }} />;
    case 'load-diet':
      return <LoadNutritionTemplateModal {...common} onSelectTemplate={loadDiet} />;
    case 'save-meal':
      return <SaveMealTemplateModal {...common} meal={action.meal} onSaveSuccess={onClose} />;
    case 'load-meal':
      return <LoadMealTemplateModal {...common} onSelectTemplate={(template, mode) => loadMeal(action.mealIndex, template, mode)} />;
  }
}
