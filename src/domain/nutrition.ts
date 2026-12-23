/**
 * Utility functions for displaying an item's `NutritionFacts`
 */

import type {
  NutritionHighlight,
  NutrientEntry,
  NutrientCategory,
} from '#types/nutrition';
import type { Translate, TranslationKey } from '#i18n/types';
import { isOwnKey } from '#domain/isOwnKey';

/** A recipe's figures per serving, in `NutritionFacts`' names and units. */
export type RecipeNutritionFacts = Pick<
  NutritionFactsValues,
  | 'calories'
  | 'protein'
  | 'totalCarbs'
  | 'totalFat'
  | 'dietaryFiber'
  | 'totalSugars'
  | 'sodium'
>;

/** The columns the macro summary, its highlights and the data check read. */
export type NutritionSummaryFacts = Pick<
  NutritionFactsValues,
  | 'calories'
  | 'protein'
  | 'totalCarbs'
  | 'totalFat'
  | 'dietaryFiber'
  | 'totalSugars'
  | 'sodium'
  | 'calcium'
  | 'iron'
  | 'potassium'
  | 'servingSize'
  | 'servingUnitText'
>;

type NutrientField =
  | 'calories'
  | 'totalFat'
  | 'saturatedFat'
  | 'transFat'
  | 'cholesterol'
  | 'sodium'
  | 'totalCarbs'
  | 'dietaryFiber'
  | 'totalSugars'
  | 'addedSugars'
  | 'protein'
  | 'vitaminD'
  | 'calcium'
  | 'iron'
  | 'potassium';

/** Every nutrient column of `NutritionFacts`, plus its serving. */
export type NutritionFactsValues = Record<NutrientField, number | null> & {
  servingSize: number | null;
  servingUnitText: string | null;
};

/** Nutrition to show for an item, and whose: a null `typicalOf` is the item's own. */
export interface ShownNutritionValues {
  facts: NutritionFactsValues;
  /** The concept these values are typical of ("chipotle peppers in adobo sauce"). */
  typicalOf: string | null;
}

/** A recipe's figures per serving as the API names them, each in its unit. */
export interface StatedRecipeNutrients {
  calories: number | null;
  proteinGrams: number | null;
  carbsGrams: number | null;
  fatGrams: number | null;
  dietaryFiberGrams: number | null;
  sugarsGrams: number | null;
  sodiumMg: number | null;
}

/** Every nutrient of `NutritionFacts` as the API names it, each in its unit. */
export interface StatedNutrients extends StatedRecipeNutrients {
  saturatedFatGrams: number | null;
  transFatGrams: number | null;
  cholesterolMg: number | null;
  addedSugarsGrams: number | null;
  vitaminDMcg: number | null;
  calciumMg: number | null;
  ironMg: number | null;
  potassiumMg: number | null;
}

export const recipeNutrientsOf = (
  stated: StatedRecipeNutrients,
): RecipeNutritionFacts => ({
  calories: stated.calories,
  protein: stated.proteinGrams,
  totalCarbs: stated.carbsGrams,
  totalFat: stated.fatGrams,
  dietaryFiber: stated.dietaryFiberGrams,
  totalSugars: stated.sugarsGrams,
  sodium: stated.sodiumMg,
});

const nutrientsOf = (
  stated: StatedNutrients,
): Record<NutrientField, number | null> => ({
  ...recipeNutrientsOf(stated),
  saturatedFat: stated.saturatedFatGrams,
  transFat: stated.transFatGrams,
  cholesterol: stated.cholesterolMg,
  addedSugars: stated.addedSugarsGrams,
  vitaminD: stated.vitaminDMcg,
  calcium: stated.calciumMg,
  iron: stated.ironMg,
  potassium: stated.potassiumMg,
});

/**
 * The API's `shownNutrition` as the screens read it. Typical values are the
 * concept's, never the product's: no total, allergen or health claim reads them.
 */
export function toShownNutrition(
  shown:
    | {
        facts: StatedNutrients & {
          servingSize: { value: number; unitText: string | null } | null;
        };
        typicalOf?: { name: string } | null;
      }
    | null
    | undefined,
): ShownNutritionValues | null {
  if (!shown) return null;
  const { servingSize } = shown.facts;
  return {
    facts: {
      ...nutrientsOf(shown.facts),
      servingSize: servingSize?.value ?? null,
      servingUnitText: servingSize?.unitText ?? null,
    },
    typicalOf: shown.typicalOf?.name ?? null,
  };
}

// =============================================================================
// PRESENCE
// =============================================================================

/** Whether the facts carry any macro the summary shows. */
export function hasNutritionData<T extends NutritionSummaryFacts>(
  facts: T | null,
): facts is T {
  if (!facts) return false;
  return [
    facts.calories,
    facts.protein,
    facts.totalCarbs,
    facts.totalFat,
    facts.dietaryFiber,
  ].some(amount => amount !== null);
}

// =============================================================================
// HIGHLIGHTS GENERATION
// =============================================================================

// An absent amount meets no threshold, a `<=` one included.
function meets(
  amount: number | null,
  comparison: '>=' | '<=',
  threshold: number,
): boolean {
  if (amount === null) return false;
  return comparison === '>=' ? amount >= threshold : amount <= threshold;
}

/**
 * Generate smart nutrition highlights based on values
 * e.g., "High Protein", "Low Fat", "Good Fiber"
 */
export function generateHighlights(
  facts: NutritionSummaryFacts | null,
): NutritionHighlight[] {
  if (!facts) return [];

  const highlights: NutritionHighlight[] = [];

  // High protein (>= 10g per serving)
  if (meets(facts.protein, '>=', 10)) {
    highlights.push({
      labelKey: 'recipes.healthGoal.HIGH_PROTEIN',
      type: 'positive',
    });
  }

  // Low fat (<= 3g per serving)
  if (meets(facts.totalFat, '<=', 3)) {
    highlights.push({
      labelKey: 'nutritionHighlights.lowFat',
      type: 'positive',
    });
  }

  // Good fiber (>= 3g per serving)
  if (meets(facts.dietaryFiber, '>=', 3)) {
    highlights.push({
      labelKey: 'nutritionHighlights.goodFiber',
      type: 'positive',
    });
  }

  // Low sugar (<= 5g per serving)
  if (meets(facts.totalSugars, '<=', 5)) {
    highlights.push({
      labelKey: 'nutritionHighlights.lowSugar',
      type: 'positive',
    });
  }

  // High sodium (>= 600mg per serving) - caution
  if (meets(facts.sodium, '>=', 600)) {
    highlights.push({
      labelKey: 'nutritionHighlights.highSodium',
      type: 'caution',
    });
  }

  // Good source of Iron (>= 10% DV, roughly 1.8mg)
  if (meets(facts.iron, '>=', 1.8)) {
    highlights.push({ labelKey: 'nutritionHighlights.iron', type: 'positive' });
  }

  // Good source of Calcium (>= 10% DV, roughly 130mg)
  if (meets(facts.calcium, '>=', 130)) {
    highlights.push({
      labelKey: 'nutritionHighlights.calcium',
      type: 'positive',
    });
  }

  // Good source of Potassium (>= 10% DV, roughly 470mg)
  if (meets(facts.potassium, '>=', 470)) {
    highlights.push({
      labelKey: 'nutritionHighlights.potassium',
      type: 'positive',
    });
  }

  return highlights;
}

// =============================================================================
// FORMATTING
// =============================================================================

/**
 * Format a nutrition value with its unit
 * e.g., formatNutritionValue(5.4, 'g') => '5.4g'
 */
export function formatNutritionValue(
  amount: number | null | undefined,
  unit: string,
): string {
  if (amount === null || amount === undefined) {
    return '-';
  }

  // Round to 1 decimal place if needed
  const rounded = Math.round(amount * 10) / 10;

  // Format as integer if whole number
  const formatted = rounded % 1 === 0 ? rounded.toString() : rounded.toFixed(1);

  return `${formatted}${unit}`;
}

/**
 * Format calorie value (no unit, just number)
 */
export function formatCalories(amount: number | null | undefined): string {
  if (amount === null || amount === undefined) {
    return '-';
  }
  return Math.round(amount).toString();
}

// =============================================================================
// DETAIL LIST ENTRIES
// =============================================================================

interface NutrientSpec {
  labelKey: TranslationKey<'common'>;
  /** The canonical unit the API stores the column in. */
  unit: 'kcal' | 'g' | 'mg' | 'mcg';
  category: NutrientCategory;
}

/** In display order within each category. */
const NUTRIENTS: Record<NutrientField, NutrientSpec> = {
  calories: { labelKey: 'labels.calories', unit: 'kcal', category: 'macro' },
  protein: { labelKey: 'labels.protein', unit: 'g', category: 'macro' },
  totalFat: {
    labelKey: 'nutrition.nutrient.totalFat',
    unit: 'g',
    category: 'macro',
  },
  saturatedFat: {
    labelKey: 'nutrition.nutrient.saturatedFat',
    unit: 'g',
    category: 'macro',
  },
  transFat: {
    labelKey: 'nutrition.nutrient.transFat',
    unit: 'g',
    category: 'macro',
  },
  cholesterol: {
    labelKey: 'nutrition.nutrient.cholesterol',
    unit: 'mg',
    category: 'macro',
  },
  totalCarbs: {
    labelKey: 'recipes.macroCarbohydrates',
    unit: 'g',
    category: 'macro',
  },
  dietaryFiber: {
    labelKey: 'recipes.macroFiber',
    unit: 'g',
    category: 'macro',
  },
  totalSugars: {
    labelKey: 'recipes.macroSugar',
    unit: 'g',
    category: 'macro',
  },
  addedSugars: {
    labelKey: 'nutrition.nutrient.addedSugars',
    unit: 'g',
    category: 'macro',
  },
  vitaminD: {
    labelKey: 'nutrition.nutrient.vitaminD',
    unit: 'mcg',
    category: 'vitamin',
  },
  sodium: {
    labelKey: 'recipes.macroSodium',
    unit: 'mg',
    category: 'mineral',
  },
  calcium: {
    labelKey: 'nutritionHighlights.calcium',
    unit: 'mg',
    category: 'mineral',
  },
  iron: {
    labelKey: 'nutritionHighlights.iron',
    unit: 'mg',
    category: 'mineral',
  },
  potassium: {
    labelKey: 'nutritionHighlights.potassium',
    unit: 'mg',
    category: 'mineral',
  },
};

const CATEGORY_ORDER: Record<NutrientCategory, number> = {
  macro: 0,
  vitamin: 1,
  mineral: 2,
};

/** Every stored nutrient, macros first, then vitamins, then minerals. */
export function getNutrientEntries(
  facts: NutritionFactsValues | null,
  t: Translate<'common'>,
): NutrientEntry[] {
  if (!facts) return [];

  const entries: NutrientEntry[] = [];
  for (const key of Object.keys(NUTRIENTS)) {
    if (!isOwnKey(NUTRIENTS, key)) continue;
    const amount = facts[key];
    if (amount === null) continue;
    const { labelKey, unit, category } = NUTRIENTS[key];
    entries.push({ key, name: t(labelKey), amount, unit, category });
  }

  return entries.sort(
    (a, b) => CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category],
  );
}

/**
 * Group nutrient entries by category for sectioned display
 */
export function groupNutrientsByCategory(
  entries: NutrientEntry[],
): Partial<Record<NutrientCategory, NutrientEntry[]>> {
  const groups: Partial<Record<NutrientCategory, NutrientEntry[]>> = {};
  for (const entry of entries) {
    const group = groups[entry.category];
    if (group) {
      group.push(entry);
    } else {
      groups[entry.category] = [entry];
    }
  }
  return groups;
}

const NUTRIENT_CATEGORY_LABEL_KEYS: Record<
  NutrientCategory,
  TranslationKey<'common'>
> = {
  macro: 'nutrition.category.macro',
  vitamin: 'nutrition.category.vitamin',
  mineral: 'nutrition.category.mineral',
};

/** A nutrient category's section heading. */
export function getCategoryLabel(
  category: NutrientCategory,
  t: Translate<'common'>,
): string {
  return t(NUTRIENT_CATEGORY_LABEL_KEYS[category]);
}
