import { array, mixed, number, object, string, type ObjectSchema } from 'yup';
import type { TranslationKey } from '#i18n';
import { commaTagsRule, lazyMessage } from '#utils/validation/common';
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
import type {
  CapturedFrom,
  IngredientFormState,
  RecipeFormState,
  StepFormState,
} from '../../types';
import { MAX_TAGS } from '#domain/entryLimits';

// The API's URL scalar takes an absolute http(s) URL of at most 2048 characters
// and refuses anything else before any resolver runs, with no field to report
// on. Blank stays valid: the field is optional and is sent as undefined.
export const httpUrl = (key: TranslationKey) =>
  string()
    .defined()
    .trim()
    .url(lazyMessage(key))
    .matches(/^https?:\/\//i, {
      message: lazyMessage(key),
      excludeEmptyString: true,
    })
    .max(2048, lazyMessage(key));

/** What a new recipe serves when its servings are left blank. */
export const DEFAULT_SERVINGS = 4;

const RECIPE_STATUSES: readonly RecipeStatus[] = [
  'DRAFT',
  'PENDING_REVIEW',
  'PUBLISHED',
];

/** The API's JSON-scalar bounds. */
const JSON_MAX_ITEMS = 1000;
const JSON_MAX_BYTES = 64 * 1024;

/** The API's recipe bounds, on create and update alike. */
const TIPS_MAX_LENGTH = 2000;

/**
 * UTF-8 BYTES, not `String.length`, which under-counts non-ASCII and would pass
 * the accented and non-Latin recipes the server refuses. Counted from code
 * points, so no `TextEncoder` is needed.
 */
function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (const char of value) {
    const point = char.codePointAt(0) ?? 0;
    if (point < 0x80) bytes += 1;
    else if (point < 0x800) bytes += 2;
    else if (point < 0x10000) bytes += 3;
    else bytes += 4;
  }
  return bytes;
}

const ingredientSchema: ObjectSchema<IngredientFormState> = object({
  id: string().defined(),
  name: string().trim().required(lazyMessage('recipes.ingredientNameRequired')),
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
  instruction: string()
    .trim()
    .required(lazyMessage('recipes.stepInstructionsRequired')),
  sortOrder: number().defined(),
});

export const recipeFormSchema: ObjectSchema<RecipeFormState> = object({
  name: string().trim().required(lazyMessage('recipes.nameRequired')),
  description: string().defined(),
  imageUrl: httpUrl('errors.field.imageUrl'),
  videoUrl: httpUrl('errors.field.videoUrl'),
  servings: string().defined(),
  prepTimeMinutes: string().defined(),
  cookTimeMinutes: string().defined(),
  caloriesPerServing: string().defined(),
  difficulty: mixed<Difficulty>().nullable().defined(),
  category: mixed<RecipeCategory>().nullable().defined(),
  cuisines: array().of(mixed<Cuisine>().defined()).defined(),
  status: mixed<RecipeStatus>().oneOf(RECIPE_STATUSES).defined(),
  diets: array().of(mixed<Diet>().defined()).defined(),
  healthGoals: array().of(mixed<HealthGoal>().defined()).defined(),
  intolerances: array().of(mixed<Intolerance>().defined()).defined(),
  ingredients: array()
    .of(ingredientSchema)
    .min(1, lazyMessage('recipes.ingredientRequired'))
    .max(
      MAX_RECIPE_INGREDIENTS,
      lazyMessage('recipes.ingredientsTooMany', {
        count: MAX_RECIPE_INGREDIENTS,
      }),
    )
    .defined(),
  // The API bounds a JSON-scalar input at 64 KiB serialized, 8 levels and 1,000
  // items; `instructions` is the one sent. Depth is fixed by this shape, so
  // size and count are checked here, not after a long save.
  steps: array()
    .of(stepSchema)
    .min(1, lazyMessage('recipes.stepRequired'))
    .max(
      JSON_MAX_ITEMS,
      lazyMessage('recipes.stepsTooMany', { count: JSON_MAX_ITEMS }),
    )
    .test('json-size', lazyMessage('recipes.stepsTooLarge'), steps =>
      steps ? utf8ByteLength(JSON.stringify(steps)) <= JSON_MAX_BYTES : true,
    )
    .defined(),
  notes: string().defined(),
  tips: string()
    .defined()
    .max(
      TIPS_MAX_LENGTH,
      lazyMessage('recipes.tipsTooLong', { count: TIPS_MAX_LENGTH }),
    ),
  originalAuthor: string().defined(),
  capturedFrom: mixed<CapturedFrom>().nullable().defined(),
  tags: commaTagsRule(MAX_TAGS),
  seen: mixed<Seen>().nullable().defined(),
  ingredientsUnread: mixed<boolean>().defined(),
});

export const recipeFormDefaults = (): RecipeFormState => ({
  name: '',
  description: '',
  imageUrl: '',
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
