import { calculateMealTotals, normalizeFoodSearchText } from '../../lib/nutritionEngine';
import { getMealFoodGramsPerUnit, type FoodMeasurement } from '../../lib/foodUnitPortion';
import type { FoodEquivalentOption, Meal, MealFoodItem, NutritionDay } from '../../types/nutrition.types';
import type { useNutritionMealEditor } from './useNutritionMealEditor';

interface Props {
  currentDay?: NutritionDay;
  dayCalories: number;
  recommendations: string;
  equivalences?: Record<string, FoodEquivalentOption[]>;
  actions: ReturnType<typeof useNutritionMealEditor>;
  onOpenFood: (index: number) => void;
  onSaveRecipe: (meal: Meal) => void;
  onLoadRecipe: (index: number) => void;
  onConfigureEquivalents: (food: MealFoodItem) => void;
  onUpdateRecommendations: (text: string) => void;
}

export function NutritionPlannerMeals({
  currentDay, dayCalories, recommendations, equivalences, actions,
  onOpenFood, onSaveRecipe, onLoadRecipe, onConfigureEquivalents, onUpdateRecommendations,
}: Props) {
  const {
    handleUpdateMealName, handleUpdateMealTime, handleSortMealsByTime, handleDeleteMeal,
    handleRemoveFoodFromMeal, handleUpdateFoodQuantity, handleAddMeal,
  } = actions;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {currentDay?.meals.map((meal, mIdx) => {
        const mealTotals = calculateMealTotals(meal.foods);
        const mealKcalPct =
          dayCalories > 0
            ? Math.round((mealTotals.calorias / dayCalories) * 100)
            : 0;

        return (
          <div
            key={meal.id}
            style={{
              background: 'rgba(255, 255, 255, 0.02)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '12px',
              overflow: 'hidden',
            }}
          >
            {/* CABECERA DE LA COMIDA */}
            <div className="nutrition-meal-header">
              <div className="nutrition-meal-header-row1">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  {/* Nombre de comida editable */}
                  <input
                    type="text"
                    value={meal.nombre}
                    onChange={(e) => handleUpdateMealName(mIdx, e.target.value)}
                    style={{
                      background: 'rgba(255, 255, 255, 0.05)',
                      border: '1px solid rgba(255, 255, 255, 0.12)',
                      borderRadius: '6px',
                      color: '#ffffff',
                      fontSize: '14px',
                      fontWeight: 800,
                      padding: '4px 8px',
                      minWidth: '110px',
                      maxWidth: '160px',
                      outline: 'none',
                    }}
                    title="Haz clic para cambiar el nombre de la comida"
                  />

                  {/* Modificador interactivo de horario */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      background: 'rgba(255, 255, 255, 0.06)',
                      border: '1px solid rgba(255, 255, 255, 0.12)',
                      borderRadius: '6px',
                      padding: '2px 8px',
                    }}
                    title="Modificar horario de la comida"
                  >
                    <span style={{ fontSize: '12px', color: 'rgba(255,255,255,0.7)' }}>🕒</span>
                    <input
                      type="time"
                      value={meal.horario || '08:00'}
                      onChange={(e) => handleUpdateMealTime(mIdx, e.target.value)}
                      onBlur={handleSortMealsByTime}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: '#91b6a1',
                        fontSize: '12px',
                        fontWeight: 700,
                        outline: 'none',
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleDeleteMeal(mIdx)}
                  style={{
                    background: 'rgba(239, 68, 68, 0.1)',
                    border: '1px solid rgba(239, 68, 68, 0.3)',
                    color: '#f87171',
                    borderRadius: '6px',
                    padding: '6px 10px',
                    fontSize: '12px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  title={`Eliminar comida «${meal.nombre}»`}
                >
                  🗑️
                </button>
              </div>

              <div className="nutrition-meal-header-row2">
                <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.8)' }}>
                  <strong>{mealTotals.calorias} kcal</strong> ({mealKcalPct}% del día) •{' '}
                  <span style={{ color: '#3b82f6' }}>P: {mealTotals.proteina}g</span> |{' '}
                  <span style={{ color: '#10b981' }}>C: {mealTotals.carbohidratos}g</span> |{' '}
                  <span style={{ color: '#f59e0b' }}>G: {mealTotals.grasa}g</span>
                </div>
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => onSaveRecipe(meal)}
                    className="nutrition-meal-btn-recipe"
                    title="Guardar esta comida como receta reutilizable (ej: Desayuno Anabólico)"
                    disabled={meal.foods.length === 0}
                  >
                    💾 Guardar Receta
                  </button>
                  <button
                    type="button"
                    onClick={() => onLoadRecipe(mIdx)}
                    className="nutrition-meal-btn-recipe"
                    title="Insertar una receta guardada en esta comida"
                  >
                    📖 Recetas
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenFood(mIdx)}
                    style={{
                      background: 'rgba(145, 182, 161, 0.12)',
                      border: '1px solid rgba(145, 182, 161, 0.4)',
                      color: '#91b6a1',
                      borderRadius: '6px',
                      padding: '6px 14px',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    + Agregar Alimento
                  </button>
                </div>
              </div>
            </div>

            {/* LISTADO DE ALIMENTOS EN LA COMIDA */}
            <div style={{ padding: '8px 12px' }}>
              {meal.foods.length === 0 ? (
                <div
                  style={{
                    padding: '18px',
                    textAlign: 'center',
                    fontSize: '12px',
                    color: '#a4b0a8',
                    fontStyle: 'italic',
                  }}
                >
                  No hay alimentos agregados a esta comida aún. Haz clic en "+ Agregar Alimento" para buscar en el catálogo.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {meal.foods.map((food, fIdx) => (
                    <div key={food.id || fIdx} className="nutrition-food-item-row">
                      <div className="nutrition-food-row-top">
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: '13px', fontWeight: 600, color: '#ffffff' }}>
                            {food.nombre}
                          </div>
                          <div style={{ fontSize: '12px', color: '#a4b0a8', marginTop: '2px' }}>
                            {food.grupo}
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          {(() => {
                            const fKey = normalizeFoodSearchText(food.nombre);
                            const configured = equivalences?.[fKey];
                            const activeCount = Array.isArray(configured)
                              ? configured.filter((c) => c.activo !== false).length
                              : 0;
                            const isConfigured = activeCount > 0;
                            return (
                              <button
                                type="button"
                                onClick={() => onConfigureEquivalents(food)}
                                style={{
                                  background: isConfigured
                                    ? 'rgba(16, 185, 129, 0.15)'
                                    : 'rgba(145, 182, 161, 0.1)',
                                  border: isConfigured
                                    ? '1px solid rgba(16, 185, 129, 0.4)'
                                    : '1px solid rgba(145, 182, 161, 0.3)',
                                  color: isConfigured ? '#34d399' : '#91b6a1',
                                  borderRadius: '6px',
                                  padding: '3px 8px',
                                  fontSize: '12px',
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                }}
                                title={
                                  isConfigured
                                    ? `Tiene ${activeCount} opciones de reemplazo activas en el PDF`
                                    : 'Configurar y revisar sustituciones equivalentes'
                                }
                              >
                                <span>{isConfigured ? '✓' : '🔄'}</span>
                                <span>
                                  {isConfigured ? `Reemplazos (${activeCount})` : 'Equivalentes'}
                                </span>
                              </button>
                            );
                          })()}
                          <button
                            type="button"
                            onClick={() => handleRemoveFoodFromMeal(mIdx, fIdx)}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              color: 'rgba(239, 68, 68, 0.7)',
                              fontSize: '16px',
                              cursor: 'pointer',
                              padding: '4px',
                            }}
                            title="Eliminar alimento"
                          >
                            🗑️
                          </button>
                        </div>
                      </div>

                      <div className="nutrition-food-row-bottom">
                        {/* Modificador de cantidad inline */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <input
                            type="number"
                            aria-label={`Cantidad de ${food.nombre}`}
                            min="0"
                            step="any"
                            value={food.cantidad === 0 ? '' : food.cantidad}
                            placeholder="0"
                            onChange={(e) => {
                              const rawVal = e.target.value;
                              if (rawVal === '') {
                                handleUpdateFoodQuantity(mIdx, fIdx, 0);
                              } else {
                                const parsed = Number(rawVal);
                                if (!isNaN(parsed)) {
                                  handleUpdateFoodQuantity(mIdx, fIdx, parsed);
                                }
                              }
                            }}
                            style={{
                              width: '64px',
                              background: 'rgba(255, 255, 255, 0.08)',
                              border: '1px solid rgba(255, 255, 255, 0.2)',
                              borderRadius: '4px',
                              color: '#ffffff',
                              padding: '4px 6px',
                              fontSize: '12px',
                              textAlign: 'center',
                              fontWeight: 700,
                            }}
                          />
                          {getMealFoodGramsPerUnit(food) ? (
                            <select className="nutrition-portion-measure" aria-label={`Medida de ${food.nombre}`}
                              value={food.unidad}
                              onChange={(event) => handleUpdateFoodQuantity(mIdx, fIdx, event.target.value as FoodMeasurement)}>
                              <option value="u">Unidades</option>
                              <option value="gr">Gramos (g)</option>
                            </select>
                          ) : <span style={{ fontSize: '12px', color: '#a4b0a8' }}>{food.unidad}</span>}
                        </div>

                        {/* Macros del alimento */}
                        <div style={{ fontSize: '12px', textAlign: 'right' }}>
                          <strong style={{ color: '#fff' }}>{food.calorias} kcal</strong>
                          <div style={{ fontSize: '12px', color: '#a4b0a8' }}>
                            <span style={{ color: '#3b82f6' }}>P: {food.proteina}g</span> |{' '}
                            <span style={{ color: '#10b981' }}>C: {food.carbohidratos}g</span> |{' '}
                            <span style={{ color: '#f59e0b' }}>G: {food.grasa}g</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })}

      {/* BOTONES DE GESTIÓN ÁGIL DE COMIDAS: AÑADIR COMIDA Y ORDENAR */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '10px',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '12px 16px',
          background: 'rgba(255, 255, 255, 0.02)',
          border: '1px dashed rgba(255, 255, 255, 0.15)',
          borderRadius: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span
            style={{
              fontSize: '12px',
              fontWeight: 700,
              color: 'rgba(255,255,255,0.7)',
              textTransform: 'none',
              letterSpacing: '0',
            }}
          >
            + Añadir Comida rápida:
          </span>
          {['Media Mañana', 'Pre-Entreno', 'Post-Entreno', 'Merienda', 'Colación', 'Snack Nocturno'].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => handleAddMeal(preset)}
              style={{
                background: 'rgba(255, 255, 255, 0.05)',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                borderRadius: '6px',
                color: '#fff',
                fontSize: '12px',
                fontWeight: 600,
                padding: '4px 10px',
                cursor: 'pointer',
                transition: 'all 0.2s',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.borderColor = '#91b6a1')}
              onMouseLeave={(e) => (e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.12)')}
            >
              + {preset}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              const name = window.prompt('Nombre de la nueva comida:', 'Comida Personalizada');
              if (name && name.trim()) {
                handleAddMeal(name.trim());
              }
            }}
            style={{
              background: 'rgba(145, 182, 161, 0.15)',
              border: '1px solid #91b6a1',
              borderRadius: '6px',
              color: '#91b6a1',
              fontSize: '12px',
              fontWeight: 700,
              padding: '4px 10px',
              cursor: 'pointer',
            }}
          >
            + Personalizada...
          </button>
        </div>

        {currentDay?.meals && currentDay.meals.length > 1 && (
          <button
            type="button"
            onClick={handleSortMealsByTime}
            style={{
              background: 'transparent',
              border: '1px solid rgba(255, 255, 255, 0.15)',
              borderRadius: '6px',
              color: 'rgba(255, 255, 255, 0.7)',
              fontSize: '12px',
              padding: '4px 10px',
              cursor: 'pointer',
            }}
            title="Reordenar las comidas del día de menor a mayor horario"
          >
            ⏱️ Ordenar por Horario
          </button>
        )}
      </div>

      {/* RECOMENDACIONES GENERALES */}
      <div
        style={{
          background: 'rgba(255, 255, 255, 0.02)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: '12px',
          padding: '16px',
        }}
      >
        <label style={{ fontSize: '12px', color: '#91b6a1', fontWeight: 700, letterSpacing: '0' }}>
          📋 RECOMENDACIONES Y PAUTAS PARA EL ATLETA
        </label>
        <textarea
          rows={4}
          value={recommendations}
          onChange={event => onUpdateRecommendations(event.target.value)}
          placeholder="Escribe pautas de hidratación, preparación de alimentos, suplementación..."
          style={{
            width: '100%',
            background: 'rgba(0, 0, 0, 0.4)',
            border: '1px solid rgba(255, 255, 255, 0.15)',
            borderRadius: '8px',
            color: '#ffffff',
            padding: '10px 14px',
            fontSize: '12px',
            lineHeight: 1.5,
            marginTop: '8px',
            outline: 'none',
          }}
        />
      </div>
    </div>
  );
}
