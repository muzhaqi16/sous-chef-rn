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
