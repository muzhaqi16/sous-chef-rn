import type { PlannedMeal } from '#entities/mealPlan/domain/mealPlan';
import type { ServingNutrition } from '#entities/mealPlan/domain/planFigures';
import type { NamedMeal } from '#features/mealPlan/domain/leftOutMeal';
import { firstNonBlank } from '#domain/firstNonBlank';
import type { Translate } from '#i18n/types';
import { MEAL_TYPE_LABEL_KEYS } from './mealPlanEnumLabels';

/** A planned meal's recipe as the device can show it. */
interface ShownRecipe {
  card: { name: string } | null | undefined;
  gone: boolean;
  notHeld: boolean;
}

/**
 * What a planned meal is called: its recipe's name, else its own. It names one
 * or the other, so neither means the recipe is gone, or shared by a member who
 * left the household.
 */
export function plannedMealName(
  { recipe, customMealName }: Pick<PlannedMeal, 'recipe' | 'customMealName'>,
  { card, gone, notHeld }: ShownRecipe,
  t: Translate<'mealPlan'>,
): string {
  const name = card?.name ?? customMealName;
  if (name != null) return name;
  if (notHeld) return t('mealPlanItem.recipeNotHeld');
  if (gone || !recipe) return t('mealPlanItem.recipeUnavailable');
  return t('labels.loading');
}

/** What a meal is called in a message: its recipe's name, else its own, else its meal type. */
export const mealName = (
  { recipe, customMealName, mealType }: NamedMeal,
  recipeNameOf: (id: string) => string | undefined,
  t: Translate<'mealPlan'>,
): string =>
  firstNonBlank(recipe && recipeNameOf(recipe.id), customMealName) ??
  t(MEAL_TYPE_LABEL_KEYS[mealType]);

/** "Dinner · 25 min · 4 servings · 520 cal · Kids' meals", each only where it is known. */
export function plannedMealDetails(
  { servings, calories }: Pick<PlannedMeal, 'servings' | 'calories'>,
  {
    mealTypeLabel,
    totalTimeMinutes,
    planName,
  }: {
    mealTypeLabel?: string;
    totalTimeMinutes?: number | null;
    planName?: string;
  },
  t: Translate<'mealPlan'>,
): string {
  return [
    mealTypeLabel,
    // A recipe with no known time stores 0, which is not "0 min".
    totalTimeMinutes != null &&
      totalTimeMinutes > 0 &&
      t('labels.min', { count: totalTimeMinutes }),
    servings != null && t('labels.servingsCount', { count: servings }),
    calories != null &&
      calories > 0 &&
      t('mealPlanItem.calories', { count: Math.round(calories) }),
    planName,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** "520 kcal · Protein 24 g · Carbs 40 g · Fat 12 g", each only where it is known. */
export function servingNutritionText(
  { calories, protein, carbs, fat }: ServingNutrition,
  t: Translate<'mealPlan'>,
): string {
  const grams = (label: string, value: number | null) =>
    value !== null &&
    `${label} ${Math.round(value)} ${t('nutritionSummary.unitGrams')}`;
  return [
    calories !== null &&
      `${Math.round(calories)} ${t('nutritionSummary.unitKcal')}`,
    grams(t('labels.protein'), protein),
    grams(t('labels.carbs'), carbs),
    grams(t('nutritionSummary.macroFat'), fat),
  ]
    .filter(Boolean)
    .join(' · ');
}
