/** The part of the day a meal is planned for. */
export type MealType =
  | 'BREAKFAST'
  | 'BRUNCH'
  | 'LUNCH'
  | 'SNACK'
  | 'DINNER'
  | 'DESSERT';

/** How long a plan runs. */
export type MealPlanType = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'CUSTOM';

/** What a template is for: a span, a meal of the day, or an occasion. */
export type TemplateCategory =
  | 'WEEKLY'
  | 'MONTHLY'
  | 'BREAKFAST'
  | 'LUNCH'
  | 'DINNER'
  | 'HOLIDAY'
  | 'SPECIAL_DIET'
  | 'CUSTOM';

/** A run of days a household or person plans meals over. */
export interface MealPlan {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly planType: MealPlanType;
  /** Its first and last day, as `LocalDate` keys; both are days of the plan. */
  readonly startDate: string;
  readonly endDate: string;
  /** The home it is shared in; null when it is the person's own. */
  readonly homeId: string | null;
}
