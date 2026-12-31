import { mixed, object, string, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
import type { FieldNamesMarkedBoolean } from 'react-hook-form';
import {
  MAX_PLAN_NAME_LENGTH,
  MAX_PLAN_TEXT_LENGTH,
  MAX_TEMPLATE_DAY_OFFSET,
} from '#features/mealPlan/domain/planLimits';
import { parseFractionalInput } from '#utils/fractionUtils';
import {
  commaTagsRule,
  parseCommaTags,
  textUpTo,
  wholeNumberRule,
  wholeServingsRule,
} from '#utils/validation/common';
import { MEAL_TYPE_ORDER } from '#domain/mealTypeOrder';
import { startingServings } from '#domain/servings';
import {
  TEMPLATE_CATEGORIES,
  type MealReference,
  type MealType,
  type TemplateCategory,
} from '#entities/mealPlan/domain/mealPlan';
import type {
  MealTemplate,
  MealTemplateChanges,
  NewMealTemplate,
  NewTemplateMeal,
  TemplateMealChanges,
} from '#entities/mealPlan/domain/mealTemplate';
import type { TemplateSlot } from '#features/mealPlan/domain/templateSlot';
import { DEFAULT_PLAN_SERVINGS } from './createMealPlanFormConfig';
import { MAX_TEMPLATE_TAGS } from '#domain/entryLimits';

const t = translateIn('mealPlan');

/** The template itself. */
export interface TemplateFormValues {
  name: string;
  category: TemplateCategory;
  defaultServings: string;
  description: string;
  tags: string;
}

/** react-hook-form's `formState.dirtyFields` for the template's form. */
export type TemplateFormDirty = Partial<
  Readonly<FieldNamesMarkedBoolean<TemplateFormValues>>
>;

/** One meal added to the template — its own form, on the same screen. */
export interface TemplateItemFormValues {
  /** The day as it is shown, from 1; blank is the first. */
  itemDay: string;
  itemMealType: MealType;
  itemName: string;
  /** Empty when the meal is a custom name rather than a saved recipe. */
  itemRecipeId: string;
  itemRecipeName: string;
  itemServings: string;
}

/** react-hook-form's `formState.dirtyFields` for the meal's form. */
export type TemplateItemFormDirty = Partial<
  Readonly<FieldNamesMarkedBoolean<TemplateItemFormValues>>
>;

/** The meal an item already holds, as the builder mirrors it. */
interface ItemMeal {
  recipeId: string | null;
  customMealName: string;
}

/** A meal the builder lists: a saved one, or one held until its template is made. */
export interface BuilderMeal extends TemplateSlot, ItemMeal {
  /** A saved meal's id, else one the builder gave it. */
  key: string;
  recipeName: string;
  servings: number;
}

export const templateSchema: ObjectSchema<TemplateFormValues> = object({
  name: textUpTo(MAX_PLAN_NAME_LENGTH).required(() =>
    t('mealTemplateBuilder.nameRequiredMessage'),
  ),
  category: mixed<TemplateCategory>().oneOf(TEMPLATE_CATEGORIES).required(),
  defaultServings: wholeServingsRule,
  description: textUpTo(MAX_PLAN_TEXT_LENGTH),
  tags: commaTagsRule(MAX_TEMPLATE_TAGS),
});

const dayRefusal = () =>
  t('mealTemplateBuilder.dayRange', { max: MAX_TEMPLATE_DAY_OFFSET + 1 });

export const templateItemSchema: ObjectSchema<TemplateItemFormValues> = object({
  itemDay: wholeNumberRule(dayRefusal, {
    min: 1,
    max: MAX_TEMPLATE_DAY_OFFSET + 1,
  }),
  itemMealType: mixed<MealType>().oneOf(MEAL_TYPE_ORDER).required(),
  // A recipe names the meal itself, so only a custom meal needs a name.
  itemName: string()
    .trim()
    .defined()
    .when('itemRecipeId', {
      is: (recipeId: string) => !recipeId,
      then: schema =>
        schema.required(() => t('mealTemplateBuilder.itemNameRequiredMessage')),
    }),
  itemRecipeId: string().defined(),
  itemRecipeName: string().defined(),
  itemServings: wholeServingsRule,
});

export const templateDefaults = (
  category: TemplateCategory,
  cooksFor: number | null = null,
): TemplateFormValues => ({
  name: '',
  category,
  defaultServings: String(startingServings(cooksFor, DEFAULT_PLAN_SERVINGS)),
  description: '',
  tags: '',
});

export const templateItemDefaults = (
  mealType: MealType,
  cooksFor: number | null = null,
): TemplateItemFormValues => ({
  itemDay: '1',
  itemMealType: mealType,
  itemName: '',
  itemRecipeId: '',
  itemRecipeName: '',
  itemServings: String(startingServings(cooksFor, DEFAULT_PLAN_SERVINGS)),
});

/** The template's form, filled from the template as the device holds it. */
export const templateFormValues = (
  template: MealTemplate,
): TemplateFormValues => ({
  name: template.name,
  category: template.templateCategory,
  description: template.description ?? '',
  defaultServings: String(template.servings),
  tags: template.tags.join(', '),
});

const servingsOf = (typed: string): number =>
  parseFractionalInput(typed) ?? DEFAULT_PLAN_SERVINGS;

/** The meal's form, filled from a meal the builder lists. */
export const templateItemFormValues = (
  meal: BuilderMeal,
): TemplateItemFormValues => ({
  itemDay: String(meal.dayOffset + 1),
  itemMealType: meal.mealType,
  itemName: meal.customMealName,
  itemRecipeId: meal.recipeId ?? '',
  itemRecipeName: meal.recipeName,
  itemServings: String(meal.servings),
});

/** A meal names a saved recipe, else the custom name. */
function mealRefOf(
  values: Pick<TemplateItemFormValues, 'itemRecipeId' | 'itemName'>,
): MealReference {
  return values.itemRecipeId
    ? { recipeId: values.itemRecipeId }
    : { customMealName: values.itemName.trim() };
}

/**
 * The ref an item edit sends, or undefined when the meal is unchanged: an
 * omitted `meal` leaves the server's recipe link untouched.
 */
function changedMealRef(
  original: ItemMeal,
  values: Pick<TemplateItemFormValues, 'itemRecipeId' | 'itemName'>,
): MealReference | undefined {
  const next = mealRefOf(values);
  if ('recipeId' in next) {
    return next.recipeId === original.recipeId ? undefined : next;
  }
  const unchanged =
    !original.recipeId && next.customMealName === original.customMealName;
  return unchanged ? undefined : next;
}

/** The template the form states, made with the meals given. */
export const newMealTemplate = (
  values: TemplateFormValues,
  meals: readonly NewTemplateMeal[],
): NewMealTemplate => ({
  name: values.name.trim(),
  templateCategory: values.category,
  description: values.description.trim() || undefined,
  servings: servingsOf(values.defaultServings),
  tags: parseCommaTags(values.tags),
  meals,
});

/** What a save changes: each field the person changed, in the app's values. */
export const templateChanges = (
  values: TemplateFormValues,
  dirty: TemplateFormDirty,
): MealTemplateChanges => ({
  ...(dirty.name && { name: values.name.trim() }),
  ...(dirty.category && { templateCategory: values.category }),
  ...(dirty.description && {
    description: values.description.trim() || null,
  }),
  ...(dirty.defaultServings && {
    servings: servingsOf(values.defaultServings),
  }),
  ...(dirty.tags && { tags: parseCommaTags(values.tags) }),
});

/** The meal the item's form states. */
export const templateMealOf = (
  values: TemplateItemFormValues,
): NewTemplateMeal & { servings: number } => ({
  dayOffset: (parseFractionalInput(values.itemDay) ?? 1) - 1,
  mealType: values.itemMealType,
  meal: mealRefOf(values),
  servings: servingsOf(values.itemServings),
});

/** The meal the item's form states, as the builder lists it under `key`. */
export function builderMealOf(
  values: TemplateItemFormValues,
  key: string,
): BuilderMeal {
  const { dayOffset, mealType, servings } = templateMealOf(values);
  return {
    key,
    dayOffset,
    mealType,
    servings,
    customMealName: values.itemRecipeId ? '' : values.itemName.trim(),
    recipeId: values.itemRecipeId || null,
    recipeName: values.itemRecipeName,
  };
}

/** A meal the builder lists, as a new template is made with it. */
export const newMealOf = ({
  dayOffset,
  mealType,
  servings,
  recipeId,
  customMealName,
}: BuilderMeal): NewTemplateMeal => ({
  dayOffset,
  mealType,
  servings,
  meal: recipeId ? { recipeId } : { customMealName },
});

/**
 * What an item edit changes: each field the person changed, and the meal when
 * it now names another than `original`.
 */
export function templateMealChanges(
  values: TemplateItemFormValues,
  dirty: TemplateItemFormDirty,
  original: ItemMeal | undefined,
): TemplateMealChanges {
  const stated = templateMealOf(values);
  const meal = original && changedMealRef(original, values);
  return {
    ...(dirty.itemDay && { dayOffset: stated.dayOffset }),
    ...(dirty.itemMealType && { mealType: stated.mealType }),
    ...(dirty.itemServings && { servings: stated.servings }),
    ...(meal && { meal }),
  };
}
