import { array, mixed, object, string, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
import { number } from '#utils/validation/number';
import type { TranslationKey } from '#i18n';
import {
  commaTagsRule,
  optionalAmountRule,
  textUpTo,
  wholeNumberRule,
  wholeServingsRule,
} from '#utils/validation/common';
import { MAX_RECIPE_INGREDIENTS } from '#domain/recipeIngredientsPaging';
import type { Diet, Intolerance } from '#domain/diet';
import type { Seen } from '#domain/seen';
import type { RecipeStatus } from '#entities/recipe/domain/recipe';
import type { HealthGoal } from '#entities/account/domain/dietaryRestriction';
import type {
  Cuisine,
  Difficulty,
  RecipeCategory,
} from '#entities/recipe/domain/recipeCategories';
import type { RecipePhoto } from '#features/recipes/domain/recipeContent';
import {
  MAX_RECIPE_AUTHOR_LENGTH,
  MAX_RECIPE_NAME_LENGTH,
  MAX_RECIPE_STEPS,
  MAX_RECIPE_TEXT_LENGTH,
  MAX_STEP_LENGTH,
  MAX_STEP_SECTION_LENGTH,
} from '#features/recipes/domain/recipeLimits';
import type {
  CapturedFrom,
  IngredientFormState,
  RecipeFormState,
  StepFormState,
} from '#features/recipes/types';
import { MAX_TAGS } from '#domain/entryLimits';

const t = translateIn('recipes');

// The API's URL scalar takes an absolute http(s) URL of at most 2048 characters
// and refuses anything else before any resolver runs, with no field to report
// on. Blank stays valid: the field is optional and is sent as undefined.
export const httpUrl = (key: TranslationKey<'recipes'>) =>
  string()
    .defined()
    .trim()
    .url(() => t(key))
    .matches(/^https?:\/\//i, {
      message: () => t(key),
      excludeEmptyString: true,
    })
    .max(2048, () => t(key));

/** The fields the form shows a message on; a refusal of any other is alerted. */
const FIELDS_WITH_MESSAGES: ReadonlyArray<keyof RecipeFormState> = [
  'name',
  'description',
  'ingredients',
  'steps',
  'tips',
  'tags',
  'originalAuthor',
];

/** The form's field a refusal names, where the form can show it there. */
export const refusedRecipeField = (field: string | null) =>
  FIELDS_WITH_MESSAGES.find(name => name === field);

/** What a new recipe serves when its servings are left blank. */
export const DEFAULT_SERVINGS = 4;

const RECIPE_STATUSES: readonly RecipeStatus[] = [
  'DRAFT',
  'PENDING_REVIEW',
  'PUBLISHED',
];

const ingredientSchema: ObjectSchema<IngredientFormState> = object({
  id: string().defined(),
  name: string()
    .trim()
    .required(() => t('recipes.ingredientNameRequired')),
  quantity: number().nullable().defined(),
  unitId: string().nullable().optional(),
  unitLabel: string().optional(),
  originalText: string().nullable().optional(),
  itemId: string().nullable().optional(),
  preparation: string().optional(),
  section: string().optional(),
  notes: string().optional(),
  isOptional: mixed<boolean>().defined(),
  sortOrder: number().defined(),
});

const stepSchema: ObjectSchema<StepFormState> = object({
  id: string().defined(),
  instruction: textUpTo(MAX_STEP_LENGTH).required(() =>
    t('recipes.stepInstructionsRequired'),
  ),
  section: textUpTo(MAX_STEP_SECTION_LENGTH),
  sortOrder: number().defined(),
});

const minutesRule = wholeNumberRule(() => t('recipes.minutesWhole'), {
  min: 0,
});

export const recipeFormSchema: ObjectSchema<RecipeFormState> = object({
  name: textUpTo(MAX_RECIPE_NAME_LENGTH).required(() =>
    t('recipes.nameRequired'),
  ),
  description: textUpTo(MAX_RECIPE_TEXT_LENGTH),
  photo: mixed<RecipePhoto>().nullable().defined(),
  videoUrl: httpUrl('errors.field.videoUrl'),
  servings: wholeServingsRule,
  prepTimeMinutes: minutesRule,
  cookTimeMinutes: minutesRule,
  caloriesPerServing: optionalAmountRule(
    () => t('recipes.caloriesNumber'),
    calories => calories >= 0,
  ),
  difficulty: mixed<Difficulty>().nullable().defined(),
  category: mixed<RecipeCategory>().nullable().defined(),
  cuisines: array().of(mixed<Cuisine>().defined()).defined(),
  status: mixed<RecipeStatus>().oneOf(RECIPE_STATUSES).defined(),
  diets: array().of(mixed<Diet>().defined()).defined(),
  healthGoals: array().of(mixed<HealthGoal>().defined()).defined(),
  intolerances: array().of(mixed<Intolerance>().defined()).defined(),
  ingredients: array()
    .of(ingredientSchema)
    .min(1, () => t('recipes.ingredientRequired'))
    .max(MAX_RECIPE_INGREDIENTS, () =>
      t('recipes.ingredientsTooMany', {
        count: MAX_RECIPE_INGREDIENTS,
      }),
    )
    .defined(),
  steps: array()
    .of(stepSchema)
    .min(1, () => t('recipes.stepRequired'))
    .max(MAX_RECIPE_STEPS, () =>
      t('recipes.stepsTooMany', { count: MAX_RECIPE_STEPS }),
    )
    .defined(),
  notes: string().defined(),
  tips: textUpTo(MAX_RECIPE_TEXT_LENGTH),
  originalAuthor: textUpTo(MAX_RECIPE_AUTHOR_LENGTH),
  capturedFrom: mixed<CapturedFrom>().nullable().defined(),
  tags: commaTagsRule(MAX_TAGS),
  seen: mixed<Seen>().nullable().defined(),
  ingredientsUnread: mixed<boolean>().defined(),
});

export const recipeFormDefaults = (): RecipeFormState => ({
  name: '',
  description: '',
  photo: null,
  videoUrl: '',
  servings: String(DEFAULT_SERVINGS),
  prepTimeMinutes: '',
  cookTimeMinutes: '',
  caloriesPerServing: '',
  difficulty: null,
  category: null,
  cuisines: [],
  status: 'DRAFT',
  diets: [],
  healthGoals: [],
  intolerances: [],
  ingredients: [],
  steps: [],
  notes: '',
  tips: '',
  originalAuthor: '',
  capturedFrom: null,
  tags: '',
  seen: null,
  ingredientsUnread: false,
});
