import { translateIn } from '#i18n';
import { boolean, date, mixed, object, string, type ObjectSchema } from 'yup';
import { startingServings } from '#domain/servings';
import type { NewMealPlan } from '#entities/mealPlan/domain/mealPlan';
import { toDateKey } from '#domain/dateKey';
import {
  MAX_PLAN_NAME_LENGTH,
  MAX_PLAN_TEXT_LENGTH,
} from '#features/mealPlan/domain/planLimits';
import {
  NEW_PLAN_TYPES,
  newPlanSpan,
  type NewPlanType,
} from '#features/mealPlan/domain/planSpan';
import { parseFractionalInput } from '#utils/fractionUtils';
import {
  optionalMoneyRule,
  parseMoneyInput,
  textUpTo,
  wholeServingsRule,
} from '#utils/validation/common';

const t = translateIn('mealPlan');

export const PERSONAL_VALUE = '__personal__';

/** A plan's servings when nobody said how many they cook for. */
export const DEFAULT_PLAN_SERVINGS = 2;

export interface CreateMealPlanFormValues {
  name: string;
  description: string;
  planType: NewPlanType;
  startsOn: Date | null;
  servings: string;
  budget: string;
  trackNutrition: boolean;
  homeSelection: string;
}

export const createMealPlanSchema: ObjectSchema<CreateMealPlanFormValues> =
  object({
    name: textUpTo(MAX_PLAN_NAME_LENGTH).required(() =>
      t('mealPlan.nameRequiredMessage'),
    ),
    description: textUpTo(MAX_PLAN_TEXT_LENGTH),
    planType: mixed<NewPlanType>().oneOf(NEW_PLAN_TYPES).required(),
    startsOn: date()
      .nullable()
      .required(() => t('mealPlan.startDateRequiredMessage')),
    servings: wholeServingsRule,
    budget: optionalMoneyRule(() => t('errors.invalidBudget')),
    trackNutrition: boolean().defined(),
    homeSelection: string().defined(),
  });

export const createMealPlanDefaults = (
  selectedHomeId: string | null | undefined,
  cooksFor: number | null = null,
): CreateMealPlanFormValues => ({
  name: '',
  description: '',
  planType: 'WEEKLY',
  startsOn: new Date(),
  servings: String(startingServings(cooksFor, DEFAULT_PLAN_SERVINGS)),
  budget: '',
  trackNutrition: false,
  homeSelection: selectedHomeId ?? PERSONAL_VALUE,
});

/** The fields that show why the server refused them. */
export type RefusablePlanField = keyof Pick<
  CreateMealPlanFormValues,
  'name' | 'description' | 'startsOn'
>;

const REFUSABLE_FIELDS: readonly RefusablePlanField[] = [
  'name',
  'description',
  'startsOn',
];

/** The field that shows a refusal naming `field`; null when none does. */
export const refusedPlanField = (
  field: string | null,
): RefusablePlanField | null =>
  REFUSABLE_FIELDS.find(name => name === field) ?? null;

/** What the plan takes from beside the form. */
interface NewPlanContext {
  /** The account's currency, which a budget is stated in. */
  currencyCode: string;
  /** The person's dietary profile, which nutrition tracking follows. */
  dietaryProfileId: string | null;
}

/** The plan the form states; null before a start day is picked. */
export function newMealPlan(
  values: CreateMealPlanFormValues,
  { currencyCode, dietaryProfileId }: NewPlanContext,
): NewMealPlan | null {
  const { startsOn, planType, homeSelection, budget } = values;
  if (!startsOn) return null;
  const amount = parseMoneyInput(budget) ?? null;
  return {
    name: values.name.trim(),
    description: values.description.trim() || undefined,
    planType,
    ...newPlanSpan(toDateKey(startsOn), planType),
    servings: parseFractionalInput(values.servings) ?? DEFAULT_PLAN_SERVINGS,
    budget: amount === null ? undefined : { amount, currencyCode },
    dietaryProfileId:
      values.trackNutrition && dietaryProfileId ? dietaryProfileId : undefined,
    homeId: homeSelection !== PERSONAL_VALUE ? homeSelection : undefined,
  };
}
