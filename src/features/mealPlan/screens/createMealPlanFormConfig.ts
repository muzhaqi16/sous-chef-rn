import { addDays, addMonths, addWeeks } from 'date-fns';
import { translateIn } from '#i18n';
import { boolean, date, mixed, object, string, type ObjectSchema } from 'yup';
import { startingServings } from '#domain/servings';
import {
  MEAL_PLAN_TYPES,
  type MealPlanType,
  type NewMealPlan,
} from '#entities/mealPlan/domain/mealPlan';
import { toDateKey } from '#domain/dateKey';

const t = translateIn('mealPlan');

export const PERSONAL_VALUE = '__personal__';

/** A plan's servings when nobody said how many they cook for. */
export const DEFAULT_PLAN_SERVINGS = 2;

export interface CreateMealPlanFormValues {
  name: string;
  description: string;
  planType: MealPlanType;
  startsOn: Date | null;
  servings: string;
  budget: string;
  trackNutrition: boolean;
  homeSelection: string;
}

export const createMealPlanSchema: ObjectSchema<CreateMealPlanFormValues> =
  object({
    name: string()
      .trim()
      .required(() => t('mealPlan.nameRequiredMessage')),
    description: string().defined(),
    planType: mixed<MealPlanType>().oneOf(MEAL_PLAN_TYPES).required(),
    startsOn: date()
      .nullable()
      .required(() => t('mealPlan.startDateRequiredMessage')),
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
  startsOn: new Date(),
  servings: String(startingServings(cooksFor, DEFAULT_PLAN_SERVINGS)),
  budget: '',
  trackNutrition: false,
  homeSelection: selectedHomeId ?? PERSONAL_VALUE,
});

/**
 * A plan's last day: a week runs seven days, and a month to the day before the
 * same day next month.
 */
function planEndDate(startsOn: Date, planType: MealPlanType): Date {
  switch (planType) {
    case 'WEEKLY':
      return addDays(startsOn, 6);
    case 'MONTHLY':
      return addDays(addMonths(startsOn, 1), -1);
    case 'CUSTOM':
    case 'DAILY':
      return addWeeks(startsOn, 1);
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
  const { startsOn: startsOn, planType, homeSelection, budget } = values;
  if (!startsOn) return null;
  // Empty clears the budget; a non-numeric entry is dropped rather than sent as NaN.
  const amount = budget.trim() === '' ? Number.NaN : Number(budget);
  return {
    name: values.name.trim(),
    description: values.description.trim() || undefined,
    planType,
    startsOn: toDateKey(startsOn),
    endsOn: toDateKey(planEndDate(startsOn, planType)),
    servings: parseInt(values.servings) || DEFAULT_PLAN_SERVINGS,
    budget: Number.isNaN(amount) ? undefined : { amount, currencyCode },
    dietaryProfileId:
      values.trackNutrition && dietaryProfileId ? dietaryProfileId : undefined,
    homeId: homeSelection !== PERSONAL_VALUE ? homeSelection : undefined,
  };
}
