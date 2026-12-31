import type { RecipeNutritionFacts } from '#domain/nutrition';
import type { TranslationKey } from '#i18n';
import type { Translate } from '#i18n/types';
import { formatMonthDayYear } from '#utils/formatters/date';

/** A recipe's cooking history; a cook is marked from the meal plan. */
export interface RecipeCooked {
  count: number;
  lastCookedAt: string | null;
}

/** The cooking history in one line; null before a first cook. */
export function cookedSummary(
  { count, lastCookedAt }: RecipeCooked,
  t: Translate<'recipes'>,
): string | null {
  if (count === 0) return null;
  if (!lastCookedAt) return t('recipes.cookedCount', { count });
  return t('recipes.cookedSummary', {
    count,
    date: formatMonthDayYear(new Date(lastCookedAt)),
  });
}

type MacroField = Exclude<keyof RecipeNutritionFacts, 'calories'>;

// The macros under the calories, in order, with the unit each is stated in.
const MACROS: {
  field: MacroField;
  labelKey: TranslationKey<'recipes'>;
  unit: string;
}[] = [
  { field: 'protein', labelKey: 'labels.protein', unit: 'g' },
  { field: 'totalCarbs', labelKey: 'recipes.macroCarbohydrates', unit: 'g' },
  { field: 'totalFat', labelKey: 'recipes.macroFat', unit: 'g' },
  { field: 'dietaryFiber', labelKey: 'recipes.macroFiber', unit: 'g' },
  { field: 'totalSugars', labelKey: 'recipes.macroSugar', unit: 'g' },
  { field: 'sodium', labelKey: 'recipes.macroSodium', unit: 'mg' },
];

interface NutrientRow {
  labelKey: TranslationKey<'recipes'>;
  value: string;
}

/** The macros a recipe states, each worded with its unit. */
export function macroRows(
  nutrition: RecipeNutritionFacts | null | undefined,
): NutrientRow[] {
  if (!nutrition) return [];
  return MACROS.flatMap(({ field, labelKey, unit }) => {
    const amount = nutrition[field];
    return amount === null
      ? []
      : [{ labelKey, value: `${Math.round(amount)} ${unit}` }];
  });
}
