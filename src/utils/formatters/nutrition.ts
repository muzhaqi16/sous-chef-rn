import type {
  NutritionFactsValues,
  NutritionSummaryFacts,
} from '#domain/nutrition';
import type { MacroSummary } from '#types/nutrition';
import { formatQuantityWithUnit } from '#utils/formatQuantity';

/** The one decimal a nutrient amount is shown to. */
const toOneDecimal = (amount: number) => Math.round(amount * 10) / 10;

/**
 * A nutrient amount in the device's separator, `5.4 g` or `5,4 g`, or its
 * figure alone where the label beside it names no unit; `-` when unknown.
 */
export function formatNutritionValue(
  amount: number | null | undefined,
  unit?: string,
): string {
  if (amount == null) return '-';
  return formatQuantityWithUnit(
    toOneDecimal(amount),
    unit ? { symbol: unit } : null,
    { notation: 'decimal' },
  );
}

/** The serving the figures are stated for, or null when the row names none. */
export function formatServing(
  facts: Pick<NutritionFactsValues, 'servingSize' | 'servingUnitText'>,
): string | null {
  const { servingSize, servingUnitText } = facts;
  const unit = servingUnitText?.trim();
  if (servingSize === null || servingSize <= 0 || !unit) return null;
  return formatQuantityWithUnit(servingSize, { symbol: unit });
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
