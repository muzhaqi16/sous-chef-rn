/**
 * The copy for each meal-plan enum, keyed by the enum so a member the schema
 * gains fails to compile until it is labelled. Keys, not strings: resolving at
 * module load would freeze the first-loaded language.
 */
import type {
  MealPlanType,
  MealType,
  TemplateCategory,
} from '#entities/mealPlan/domain/mealPlan';
import type { PickerDietTag } from '#features/recipes/hooks/useRecipeTextSearch';
import type { TranslationKey } from '#i18n';

export const MEAL_TYPE_LABEL_KEYS: Record<
  MealType,
  TranslationKey<'mealPlan'>
> = {
  BREAKFAST: 'labels.breakfast',
  BRUNCH: 'labels.brunch',
  LUNCH: 'labels.lunch',
  SNACK: 'usagePurpose.SNACK',
  DINNER: 'labels.dinner',
  DESSERT: 'labels.dessert',
};

export const TEMPLATE_CATEGORY_LABEL_KEYS: Record<
  TemplateCategory,
  TranslationKey<'mealPlan'>
> = {
  WEEKLY: 'labels.weekly',
  MONTHLY: 'labels.monthly',
  BREAKFAST: 'labels.breakfast',
  LUNCH: 'labels.lunch',
  DINNER: 'labels.dinner',
  HOLIDAY: 'saveAsTemplate.categoryHoliday',
  SPECIAL_DIET: 'saveAsTemplate.categorySpecialDiet',
  CUSTOM: 'saveAsTemplate.categoryCustom',
};

export const MEAL_PLAN_TYPE_LABEL_KEYS: Record<
  MealPlanType,
  TranslationKey<'mealPlan'>
> = {
  DAILY: 'mealPlan.daily',
  WEEKLY: 'mealPlan.weekly',
  MONTHLY: 'mealPlan.monthly',
  CUSTOM: 'storageLocationForm.typeCustom',
};

/** What a recipe search says a result suits. */
export const DIET_TAG_LABEL_KEYS: Record<
  PickerDietTag,
  TranslationKey<'mealPlan'>
> = {
  vegan: 'recipes.diet.VEGAN',
  vegetarian: 'recipes.diet.VEGETARIAN',
  glutenFree: 'recipes.diet.GLUTEN_FREE',
  dairyFree: 'recipes.dairyFree',
};
