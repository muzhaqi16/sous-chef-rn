import { catalogKey } from '#domain/catalogRecipes';
import type { RecipeRow as HeldRecipe } from '#entities/recipe/recipeRows.generated';
import type { SearchRecipesQuery } from '#features/recipes/hooks/useRecipeSearch.generated';
import type {
  CatalogRecipesByIngredientsQuery,
  RandomCatalogRecipesQuery,
} from '#features/recipes/hooks/useCatalogDiscovery.generated';
import type { RecipeSuggestionsQuery } from '#features/recipes/hooks/useServerRecipeSuggestions.generated';

type FoundNode = SearchRecipesQuery['searchRecipes']['edges'][number]['node'];

/** A recipe the API holds, as search lists it: the held row where there is one. */
export type FoundRecipe = Pick<
  HeldRecipe,
  | 'id'
  | 'version'
  | 'name'
  | 'imageUrl'
  | 'servings'
  | 'totalTimeMinutes'
  | 'diets'
  | 'freeOf'
>;

/** A catalog recipe the API does not hold yet, as search lists it. */
export type FoundHit = Extract<FoundNode, { __typename: 'CatalogRecipeHit' }>;

/** A catalog recipe that uses some of the ingredients asked about. */
export type IngredientMatch =
  CatalogRecipesByIngredientsQuery['catalogRecipesByIngredients']['matches'][number];

export type RandomHit =
  RandomCatalogRecipesQuery['randomCatalogRecipes']['recipes'][number];

/** A suggested recipe as its card shows it: the held row where there is one. */
export type SuggestedRecipe = Pick<
  HeldRecipe,
  'id' | 'name' | 'imageUrl' | 'servings' | 'totalTimeMinutes'
>;

export type RecipeSuggestion = Omit<
  RecipeSuggestionsQuery['recipeSuggestions'][number],
  'recipe'
> & { recipe: SuggestedRecipe };

/**
 * A search result or suggestion as it is kept: the row a source returned, with
 * no copy written. The list writes its copy when it renders, so it reads in the
 * language it is shown in, not the one it was fetched in.
 */
export type RecipeRow =
  | { source: 'recipe'; recipe: FoundRecipe }
  | { source: 'catalog'; hit: FoundHit }
  /** What the pantry, or the ingredients picked, can make. */
  | { source: 'pantry'; match: IngredientMatch }
  /** A suggestion for an empty pantry. */
  | { source: 'random'; hit: RandomHit }
  /**
   * The server's suggestion from what the household holds, with the names of
   * the expiring stacks it uses, as the pantry's rows hold them.
   */
  | {
      source: 'suggestion';
      suggestion: RecipeSuggestion;
      expiring: readonly string[];
    };

/** What a text search lists: a recipe the API holds, or a catalog one. */
export type FoundRow = Extract<RecipeRow, { source: 'recipe' | 'catalog' }>;

export const foundRow = (node: FoundNode): FoundRow =>
  node.__typename === 'Recipe'
    ? { source: 'recipe', recipe: node }
    : { source: 'catalog', hit: node };

/** A row's list key: one per recipe, whichever source listed it. */
export function rowKey(row: RecipeRow): string {
  switch (row.source) {
    case 'recipe':
      return `recipe-${row.recipe.id}`;
    case 'suggestion':
      return `recipe-${row.suggestion.recipe.id}`;
    case 'catalog':
    case 'random':
      return catalogKey(row.hit);
    case 'pantry':
      return catalogKey(row.match.recipe);
  }
}
