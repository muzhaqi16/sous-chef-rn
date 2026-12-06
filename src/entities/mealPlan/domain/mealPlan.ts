import type { Money } from '#domain/money';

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
  /** How many a meal serves when it does not say. */
  readonly servings: number;
  /** Whose plan it is: the one a home's rights treat as its owner. */
  readonly ownerId: string;
  /** Who made it, shown by name; null when the server records no one. */
  readonly creatorId: string | null;
  /** What it may spend; null when it sets no budget. */
  readonly budget: Money | null;
  /** The dietary profile its nutrition goals track; null when it tracks none. */
  readonly dietaryProfileId: string | null;
}

/** A meal on one of a plan's days: a recipe, or a meal named by itself. */
export interface PlannedMeal {
  readonly id: string;
  /** Its day, as a `LocalDate` key. */
  readonly date: string;
  readonly mealType: MealType;
  readonly recipe: { readonly id: string } | null;
  readonly customMealName: string | null;
  readonly servings: number | null;
  readonly calories: number | null;
  readonly isCompleted: boolean;
  /** The cook that completed it; null when none did. */
  readonly cookingLogId: string | null;
}
