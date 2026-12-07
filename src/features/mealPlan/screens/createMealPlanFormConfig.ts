import { addDays, addMonths, addWeeks } from 'date-fns';
import { boolean, date, mixed, object, string, type ObjectSchema } from 'yup';
import { startingServings } from '#domain/servings';
import {
  MEAL_PLAN_TYPES,
  type MealPlanType,
  type NewMealPlan,
} from '#entities/mealPlan/domain/mealPlan';
import { toDateKey } from '#utils/dateUtils';
import { lazyMessage } from '#utils/validation/common';

export const PERSONAL_VALUE = '__personal__';

/** A plan's servings when nobody said how many they cook for. */
export const DEFAULT_PLAN_SERVINGS = 2;

export interface CreateMealPlanFormValues {
  name: string;
  description: string;
  planType: MealPlanType;
  startDate: Date | null;
  servings: string;
  budget: string;
  trackNutrition: boolean;
  homeSelection: string;
}

export const createMealPlanSchema: ObjectSchema<CreateMealPlanFormValues> =
  object({
    name: string().trim().required(lazyMessage('mealPlan.nameRequiredMessage')),
    description: string().defined(),
    planType: mixed<MealPlanType>().oneOf(MEAL_PLAN_TYPES).required(),
    startDate: date()
      .nullable()
      .required(lazyMessage('mealPlan.startDateRequiredMessage')),
    servings: string().defined(),
    budget: string().defined(),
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
  startDate: new Date(),
  servings: String(startingServings(cooksFor, DEFAULT_PLAN_SERVINGS)),
  budget: '',
  trackNutrition: false,
  homeSelection: selectedHomeId ?? PERSONAL_VALUE,
});

/**
 * A plan's last day: a week runs seven days, and a month to the day before the
 * same day next month.
 */
function planEndDate(startDate: Date, planType: MealPlanType): Date {
  switch (planType) {
    case 'WEEKLY':
      return addDays(startDate, 6);
    case 'MONTHLY':
      return addDays(addMonths(startDate, 1), -1);
    case 'CUSTOM':
    case 'DAILY':
      return addWeeks(startDate, 1);
  }
}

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
  const { startDate, planType, homeSelection, budget } = values;
  if (!startDate) return null;
  // Empty clears the budget; a non-numeric entry is dropped rather than sent as NaN.
  const amount = budget.trim() === '' ? Number.NaN : Number(budget);
  return {
    name: values.name.trim(),
    description: values.description.trim() || undefined,
    planType,
    startDate: toDateKey(startDate),
    endDate: toDateKey(planEndDate(startDate, planType)),
    servings: parseInt(values.servings) || DEFAULT_PLAN_SERVINGS,
    budget: Number.isNaN(amount) ? undefined : { amount, currencyCode },
    dietaryProfileId:
      values.trackNutrition && dietaryProfileId ? dietaryProfileId : undefined,
    homeId: homeSelection !== PERSONAL_VALUE ? homeSelection : undefined,
  };
}
