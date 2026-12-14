import type {
  NutritionFactsValues,
  NutritionSummaryFacts,
} from '#domain/nutrition';
import type { MacroSummary } from '#types/nutrition';
import { formatQuantityForDisplay } from '#utils/formatQuantity';

/** The serving the figures are stated for, or null when the row names none. */
export function formatServing(
  facts: Pick<NutritionFactsValues, 'servingSize' | 'servingUnit'>,
): string | null {
  const { servingSize, servingUnit } = facts;
  const unit = servingUnit?.trim();
  if (servingSize === null || servingSize <= 0 || !unit) return null;
  return `${formatQuantityForDisplay(servingSize)} ${unit}`;
}

/** Calories, protein, carbs and fat, as the API stores them. */
export function extractMacroSummary(
  facts: NutritionSummaryFacts | null,
): MacroSummary {
  if (!facts) {
    return {
      calories: null,
      protein: null,
      carbs: null,
      fat: null,
      servingSize: null,
    };
  }

  return {
    calories: facts.calories,
    protein: facts.protein,
    carbs: facts.totalCarbs,
    fat: facts.totalFat,
    servingSize: formatServing(facts),
  };
}
