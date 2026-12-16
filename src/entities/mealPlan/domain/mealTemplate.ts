import type { MealReference, MealType, TemplateCategory } from './mealPlan';

/** A run of meals by day, from which a plan is laid down on a start date. */
export interface MealTemplate {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly templateCategory: TemplateCategory;
  /** The days it declares; a meal can fall past them (`templateSpan`). */
  readonly durationDays: number;
  /** How many a meal serves when it does not say. */
  readonly servings: number;
  /** The home it is shared in; null when it is the person's own. */
  readonly homeId: string | null;
  /** Who made it: the one a home's rights treat as its owner. */
  readonly ownerId: string;
  readonly tags: readonly string[];
}

/** A meal on one of a template's days: a recipe, or a meal named by itself. */
export interface TemplateMeal {
  readonly id: string;
  /** Its day, counted from the template's first, which is 0. */
  readonly dayOffset: number;
  readonly mealType: MealType;
  readonly recipe: { readonly id: string } | null;
  readonly customMealName: string | null;
  readonly servings: number | null;
  readonly notes: string | null;
}

/** A template's meal as its maker states it. */
export interface NewTemplateMeal {
  /** Minted on the device when absent. */
  readonly id?: string;
  readonly dayOffset: number;
  readonly mealType: MealType;
  readonly meal: MealReference;
  readonly servings?: number;
  readonly notes?: string;
}

/** A template as its maker states it, with the meals it is made with. */
export interface NewMealTemplate {
  /** Minted on the device when absent. */
  readonly id?: string;
  readonly name: string;
  readonly description?: string;
  readonly templateCategory?: TemplateCategory;
  readonly durationDays?: number;
  /** How many a meal serves when it does not say. */
  readonly servings?: number;
  readonly tags?: readonly string[];
  readonly homeId?: string;
  readonly meals?: readonly NewTemplateMeal[];
}

/** What an edit changes on a template: a field left out stays, and a null clears it. */
export interface MealTemplateChanges {
  readonly name?: string;
  readonly description?: string | null;
  readonly templateCategory?: TemplateCategory;
  /** How many a meal serves when it does not say. */
  readonly servings?: number;
  readonly tags?: readonly string[];
}

/** What an edit changes on a template's meal: a field left out stays. */
export interface TemplateMealChanges {
  readonly dayOffset?: number;
  readonly mealType?: MealType;
  readonly meal?: MealReference;
  readonly servings?: number;
}
