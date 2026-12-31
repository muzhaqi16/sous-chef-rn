import { firstNonBlank } from '#domain/firstNonBlank';
import type { RecipeNutritionFacts } from '#domain/nutrition';
import type { RecipeDetails } from '#features/recipes/domain/recipeContent';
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

/**
 * Who wrote a recipe and where it came from, a line each, and the original's
 * address; null with no one to credit. A link alone still names a source.
 */
export function recipeCredit(
  {
    author,
    sourceName,
    sourceUrl,
  }: { author?: string; sourceName?: string; sourceUrl?: string },
  t: Translate<'recipes'>,
): { lines: string[]; url: string | undefined } | null {
  const url = firstNonBlank(sourceUrl);
  const source =
    firstNonBlank(sourceName) ??
    (url && !author ? t('recipes.externalSource') : undefined);
  const lines = [
    ...(author ? [t('recipes.byAuthor', { author })] : []),
    ...(source ? [t('recipes.recipeFrom', { source })] : []),
  ];
  return lines.length > 0 ? { lines, url } : null;
}

type DietFlag = 'vegetarian' | 'vegan' | 'glutenFree' | 'dairyFree';

const DIET_FLAGS: readonly {
  flag: DietFlag;
  label: TranslationKey<'recipes'>;
}[] = [
  { flag: 'vegetarian', label: 'labels.vegetarian' },
  { flag: 'vegan', label: 'labels.vegan' },
  { flag: 'glutenFree', label: 'recipes.diet.GLUTEN_FREE' },
  { flag: 'dairyFree', label: 'recipes.dairyFree' },
];

/** The diets a recipe keeps, from the provider's own data. */
export const dietTagKeys = (
  recipe: Partial<Record<DietFlag, boolean>>,
): TranslationKey<'recipes'>[] =>
  DIET_FLAGS.filter(({ flag }) => recipe[flag] === true).map(
    ({ label }) => label,
  );

type DetailsNotice = Record<'title' | 'subtitle', TranslationKey<'recipes'>>;

const DETAILS_NOTICE: Readonly<
  Record<Exclude<RecipeDetails, 'complete' | 'opening'>, DetailsNotice>
> = {
  pending: {
    title: 'recipes.catalogPendingTitle',
    subtitle: 'recipes.catalogPendingSubtitle',
  },
  unavailable: {
    title: 'recipes.catalogUnavailableTitle',
    subtitle: 'recipes.catalogUnavailableSubtitle',
  },
  held: {
    title: 'dataState.partialTitle',
    subtitle: 'dataState.partialBody',
  },
};

/** What a catalog recipe still lacks, above the parts it would fill. */
export const detailsNotice = (
  details: keyof typeof DETAILS_NOTICE,
  isSaved: boolean,
): DetailsNotice =>
  // A saved recipe's fetch is already queued, so it is not asked to save.
  details === 'pending' && isSaved
    ? {
        title: DETAILS_NOTICE.pending.title,
        subtitle: 'recipes.catalogPendingSavedSubtitle',
      }
    : DETAILS_NOTICE[details];
