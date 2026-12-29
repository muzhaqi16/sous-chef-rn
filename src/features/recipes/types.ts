import type { Diet, Intolerance } from '#domain/diet';
import type { Seen } from '#domain/seen';
import type { RecipeStatus } from '#entities/recipe/domain/recipe';
import type { HealthGoal } from '#entities/account/domain/dietaryRestriction';
import type {
  Cuisine,
  Difficulty,
  RecipeCategory,
} from '#entities/recipe/domain/recipeCategories';
import type { RecipePhoto } from '#features/recipes/domain/recipeContent';

export interface IngredientFormState {
  id: string; // local temp id
  name: string;
  /** Null when the recipe states no amount ("salt, to taste"). */
  quantity: number | null;
  unitId?: string | null;
  /** The unit as shown; the form holds only its id otherwise. */
  unitLabel?: string;
  /** The line as written, from a capture or a paste; sent back on save. */
  originalText?: string | null;
  itemId?: string | null;
  preparation?: string;
  section?: string;
  notes?: string;
  isOptional: boolean;
  sortOrder: number;
}

export interface StepFormState {
  id: string; // local temp id
  instruction: string;
  /** The heading it falls under; blank for none. */
  section: string;
  sortOrder: number;
}

/** The publisher or site a capture named, and the link it read. */
export interface CapturedFrom {
  source: string | null;
  sourceUrl: string | null;
}

export interface RecipeFormState {
  // Basic
  name: string;
  description: string;
  photo: RecipePhoto | null;
  videoUrl: string;
  servings: string;
  prepTimeMinutes: string;
  cookTimeMinutes: string;
  caloriesPerServing: string;
  // Category
  difficulty: Difficulty | null;
  category: RecipeCategory | null;
  cuisines: Cuisine[];
  status: RecipeStatus;
  // Tags
  diets: Diet[];
  healthGoals: HealthGoal[];
  intolerances: Intolerance[];
  // Nested
  ingredients: IngredientFormState[];
  steps: StepFormState[];
  // Meta
  notes: string;
  tips: string;
  originalAuthor: string;
  // Where a capture read the recipe: sent with a create, and no field shows it.
  capturedFrom: CapturedFrom | null;
  // Comma-separated recipe tags (freeform), split into a string[] on save.
  tags: string;
  // The recipe as the form loaded it; null for a new recipe.
  seen: Seen | null;
  // The recipe is over the ingredient limit, so the form loaded only the first
  // page of its ingredients, which a save would replace the whole list with;
  // false for a new recipe.
  ingredientsUnread: boolean;
}

/** The pantry a cook draws on, and its home; null where there is none. */
export interface CookPantry {
  readonly homeId: string | null;
  readonly pantryId: string | null;
}

/** What became of a confirmed cook: the sheet closes, or stays as entered. */
export type CookConfirmOutcome = 'done' | 'retry';
