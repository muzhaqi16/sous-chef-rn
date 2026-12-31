import type { Diet, Intolerance } from '#domain/diet';
import type { Seen } from '#domain/seen';
import type {
  IngredientUnit,
  RecipeStatus,
  RecipeStep,
} from '#entities/recipe/domain/recipe';
import type {
  Cuisine,
  Difficulty,
  RecipeCategory,
} from '#entities/recipe/domain/recipeCategories';
import type { HealthGoal } from '#entities/account/domain/dietaryRestriction';

/**
 * How much of a recipe there is to show. A catalog recipe the API has not
 * fetched carries only its name and image: `pending` until a save brings the
 * rest in, `unavailable` when its provider does not have it. Offline, one never
 * opened on this device is `held`: what the row showed.
 */
export type RecipeDetails =
  | 'complete'
  | 'opening'
  | 'pending'
  | 'unavailable'
  | 'held';

/** One ingredient line as its author wrote it. */
export interface RecipeLineContent {
  readonly name: string;
  /** Null when the line states no amount ("salt, to taste"). */
  readonly quantity: number | null;
  /** Null when the line names no unit: a typed one is resolved before it is saved. */
  readonly unitId: string | null;
  readonly itemId: string | null;
  /** The line as it was written or captured. */
  readonly originalText: string | null;
  readonly preparation: string | null;
  readonly section: string | null;
  readonly notes: string | null;
  readonly isOptional: boolean;
}

/** One step as its author wrote it: its place in the list numbers it. */
export type RecipeStepContent = Omit<RecipeStep, 'number'>;

/** A recipe's photo as its form holds it. */
export interface RecipePhoto {
  /**
   * What the device shows: the picked file, or the image the recipe has. Null
   * for a capture's staged photo, which only the server can read.
   */
  readonly uri: string | null;
  /** A new upload's key, which a save sends; null for the photo the recipe has. */
  readonly uploadKey: string | null;
}

/**
 * A recipe's content as its author writes it, whole: what a create or an edit
 * sends. A blank field is null.
 */
export interface RecipeContent {
  readonly name: string;
  readonly description: string | null;
  readonly status: RecipeStatus;
  /** Null for none: an edit removes the photo the recipe has. */
  readonly photo: RecipePhoto | null;
  readonly videoUrl: string | null;
  /** Null when blank: an edit then keeps the servings the recipe has. */
  readonly servings: number | null;
  readonly prepTimeMinutes: number | null;
  readonly cookTimeMinutes: number | null;
  readonly caloriesPerServing: number | null;
  readonly difficulty: Difficulty | null;
  readonly recipeCategory: RecipeCategory | null;
  readonly cuisines: readonly Cuisine[];
  readonly diets: readonly Diet[];
  readonly healthGoals: readonly HealthGoal[];
  readonly intolerances: readonly Intolerance[];
  readonly lines: readonly RecipeLineContent[];
  /** The method, in order. */
  readonly steps: readonly RecipeStepContent[];
  readonly notes: string | null;
  readonly tips: string | null;
  readonly tags: readonly string[];
  readonly originalAuthor: string | null;
}

/** A recipe to create, and where a capture read it. */
export interface NewRecipe extends RecipeContent {
  readonly source: string | null;
  readonly sourceUrl: string | null;
}

/** An edit of a recipe: its whole content, judged from the recipe it opened on. */
export interface RecipeEdit {
  readonly content: RecipeContent;
  /** The recipe as the edit opened it; null before it was read. */
  readonly seen: Seen | null;
  /** The edit holds part of the list: a recipe over the ingredient limit. */
  readonly linesUnread: boolean;
}

/** One line of a recipe as its edit opens. */
export interface EditableLine
  extends Omit<RecipeLineContent, 'unitId' | 'itemId'> {
  readonly unit: IngredientUnit | null;
  readonly item: { readonly id: string } | null;
  readonly sortOrder: number;
}

/**
 * A recipe as its edit opens: what a pending edit proposes over the recipe,
 * else the recipe, with its own status.
 */
export interface EditableRecipe
  extends Omit<RecipeContent, 'servings' | 'lines'> {
  readonly servings: number;
  readonly lines: readonly EditableLine[];
  /** The device holds part of the list: a recipe over the ingredient limit. */
  readonly linesUnread: boolean;
  /** The recipe as it was read: an edit of it is judged from this. */
  readonly seen: Seen;
}
