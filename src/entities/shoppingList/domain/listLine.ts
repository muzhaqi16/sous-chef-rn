/** A line on a list, as the list shows it. */
export interface ShoppingListLine {
  readonly id: string;
  readonly name: string;
}

/** The flow that put a line on a list, as the server names it. */
export type LineOrigin =
  | 'EXPIRING'
  | 'FROM_MEAL_PLAN'
  | 'FROM_RECIPE'
  | 'LOW_STOCK'
  | 'MANUAL'
  | 'PANTRY_MISSING'
  | 'RECURRING'
  | 'SUGGESTED';

/** The planned meal and recipe line a line was added for. */
export interface PlannedSource {
  readonly mealPlanId: string;
  readonly mealPlanItemId: string;
  readonly recipeId: string;
  readonly recipeIngredientId: string;
}

/** A line the person adds: a catalog item, else the name typed for one. */
export interface NewListLine {
  /** Minted on the device, so a replay lands on the same line. */
  readonly id: string;
  readonly name: string;
  readonly itemId?: string | null;
  readonly unitId?: string | null;
  /** The unit as typed, for a line naming none of the catalog's. */
  readonly unitName?: string | null;
  readonly quantity?: number | null;
  readonly quantityInput?: string | null;
  readonly category?: string | null;
  readonly notes?: string | null;
  /** Where it sits among the list's lines. */
  readonly sortOrder?: string | null;
  readonly source?: PlannedSource;
}
