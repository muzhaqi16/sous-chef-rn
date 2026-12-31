// Recipe search filters, in the app's names for the API's values. `labelKey` resolves to the
// translated chip label. Shared by RecipeFilterSheet (selection UI) and
// ActiveFilterChipsRow (active-filter display).

import { isLifestyleDiet, withDietPicked } from '#domain/dietary';
import type { TranslationKey } from '#i18n';
import type { Translate } from '#i18n/types';
import type { Diet, Intolerance } from '#domain/diet';
import type { RecipeCategory } from '#entities/recipe/domain/recipeCategories';

/** The categories the meal-type filter offers (`MEAL_TYPES`). */
export type MealTypeCategory = Extract<
  RecipeCategory,
  'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK' | 'DESSERT'
>;

export interface RecipeFilters {
  diet: Diet[];
  intolerances: Intolerance[];
  mealType: MealTypeCategory | null;
  maxReadyTime: number | null;
}

export const DEFAULT_FILTERS: RecipeFilters = {
  diet: [],
  intolerances: [],
  mealType: null,
  maxReadyTime: null,
};

export interface RecipeFilterOption<V extends string> {
  labelKey: TranslationKey<'recipes'>;
  value: V;
}

export const DIET_OPTIONS: RecipeFilterOption<Diet>[] = [
  { labelKey: 'labels.vegetarian', value: 'VEGETARIAN' },
  { labelKey: 'recipeFilters.diets.vegan', value: 'VEGAN' },
  { labelKey: 'recipes.diet.GLUTEN_FREE', value: 'GLUTEN_FREE' },
  { labelKey: 'recipeFilters.diets.ketogenic', value: 'KETO' },
  { labelKey: 'recipes.diet.PALEO', value: 'PALEO' },
  { labelKey: 'recipeFilters.diets.pescetarian', value: 'PESCETARIAN' },
  {
    labelKey: 'recipeFilters.diets.lactoVegetarian',
    value: 'LACTO_VEGETARIAN',
  },
  { labelKey: 'recipeFilters.diets.ovoVegetarian', value: 'OVO_VEGETARIAN' },
  { labelKey: 'recipes.diet.PRIMAL', value: 'PRIMAL' },
  { labelKey: 'labels.lowFodmap', value: 'LOW_FODMAP' },
  { labelKey: 'recipes.diet.WHOLE30', value: 'WHOLE30' },
];

export const INTOLERANCE_OPTIONS: RecipeFilterOption<Intolerance>[] = [
  { labelKey: 'recipes.intolerance.DAIRY', value: 'DAIRY' },
  { labelKey: 'recipes.intolerance.EGG', value: 'EGG' },
  { labelKey: 'recipes.intolerance.GLUTEN', value: 'GLUTEN' },
  { labelKey: 'recipes.intolerance.GRAIN', value: 'GRAIN' },
  { labelKey: 'recipes.intolerance.PEANUT', value: 'PEANUT' },
  { labelKey: 'recipes.intolerance.SEAFOOD', value: 'SEAFOOD' },
  { labelKey: 'recipes.intolerance.SESAME', value: 'SESAME' },
  { labelKey: 'recipes.intolerance.SHELLFISH', value: 'SHELLFISH' },
  { labelKey: 'recipes.intolerance.SOY', value: 'SOY' },
  {
    labelKey: 'labels.sulfite',
    value: 'SULFITE',
  },
  { labelKey: 'recipes.intolerance.TREE_NUT', value: 'TREE_NUT' },
  { labelKey: 'recipes.intolerance.WHEAT', value: 'WHEAT' },
  { labelKey: 'recipes.intolerance.FISH', value: 'FISH' },
];

// The diets held one per group, then the constraints that stack on them.
export const LIFESTYLE_DIET_OPTIONS = DIET_OPTIONS.filter(option =>
  isLifestyleDiet(option.value),
);

export const CONSTRAINT_DIET_OPTIONS = DIET_OPTIONS.filter(
  option => !isLifestyleDiet(option.value),
);

export const MEAL_TYPES: RecipeFilterOption<MealTypeCategory>[] = [
  { labelKey: 'labels.breakfast', value: 'BREAKFAST' },
  { labelKey: 'labels.lunch', value: 'LUNCH' },
  { labelKey: 'labels.dinner', value: 'DINNER' },
  { labelKey: 'usagePurpose.SNACK', value: 'SNACK' },
  { labelKey: 'labels.dessert', value: 'DESSERT' },
];

/** The longest times a search offers, in minutes. */
export const COOK_TIMES = [15, 30, 45, 60];

/** The i18n label key for a filter value; undefined for a value no option lists. */
function filterOptionLabelKey<V extends string>(
  options: readonly RecipeFilterOption<V>[],
  value: V,
): TranslationKey<'recipes'> | undefined {
  return options.find(option => option.value === value)?.labelKey;
}

const sameMembers = <V>(a: readonly V[], b: readonly V[]): boolean =>
  a.length === b.length && a.every(value => b.includes(value));

/** Whether a search by either would ask the same. */
export const sameFilters = (a: RecipeFilters, b: RecipeFilters): boolean =>
  a.mealType === b.mealType &&
  a.maxReadyTime === b.maxReadyTime &&
  sameMembers(a.diet, b.diet) &&
  sameMembers(a.intolerances, b.intolerances);

/**
 * A diet picked or taken back. A pick replaces only the diet of its group it
 * rules out (Vegan replaces Vegetarian; Keto sits beside it); constraints stack.
 */
export const withDietToggled = (
  filters: RecipeFilters,
  diet: Diet,
): RecipeFilters => ({
  ...filters,
  diet: filters.diet.includes(diet)
    ? filters.diet.filter(held => held !== diet)
    : withDietPicked(filters.diet, diet),
});

export type RemovableFilterKind =
  | 'diet'
  | 'intolerance'
  | 'mealType'
  | 'maxReadyTime';

/** One filter a search took, worded, and what takes it off. */
export interface ActiveFilter {
  key: string;
  label: string;
  kind: RemovableFilterKind;
  value?: string;
}

export function activeFilterList(
  filters: RecipeFilters,
  t: Translate<'recipes'>,
): ActiveFilter[] {
  // A value no option lists (an enum member added after this build) shows as written.
  const labelFor = <V extends string>(
    options: readonly RecipeFilterOption<V>[],
    value: V,
  ) => {
    const labelKey = filterOptionLabelKey(options, value);
    return labelKey ? t(labelKey) : value;
  };
  const { diet, intolerances, mealType, maxReadyTime } = filters;
  return [
    ...diet.map(
      (value): ActiveFilter => ({
        key: `diet-${value}`,
        label: labelFor(DIET_OPTIONS, value),
        kind: 'diet',
        value,
      }),
    ),
    ...intolerances.map(
      (value): ActiveFilter => ({
        key: `intolerance-${value}`,
        label: labelFor(INTOLERANCE_OPTIONS, value),
        kind: 'intolerance',
        value,
      }),
    ),
    ...(mealType
      ? [
          {
            key: `mealType-${mealType}`,
            label: labelFor(MEAL_TYPES, mealType),
            kind: 'mealType',
          } satisfies ActiveFilter,
        ]
      : []),
    ...(maxReadyTime
      ? [
          {
            key: `maxReadyTime-${maxReadyTime}`,
            label: t('recipes.maxTimeChip', { count: maxReadyTime }),
            kind: 'maxReadyTime',
          } satisfies ActiveFilter,
        ]
      : []),
  ];
}
