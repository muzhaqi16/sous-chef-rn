import { skipToken, useQuery } from '@apollo/client/react';
import { usePantryItems } from '#entities/pantryItem/pantryItemData';
import type { RecipeSummary } from '#entities/recipe/domain/recipe';
import { useRowFirstRecipes } from '#entities/recipe/heldRecipes';
import type {
  DiscoveryDiet,
  RecipeResult,
  RecipeSuggestion,
} from '#features/recipes/domain/discovery';
import {
  CatalogRecipesByIngredientsDocument,
  RandomCatalogRecipesDocument,
  type CatalogRecipesByIngredientsQuery,
  type RandomCatalogRecipesQuery,
} from '#features/recipes/hooks/useCatalogDiscovery.generated';
import { useCatalogReadOptions } from '#features/recipes/hooks/useCatalogReadOptions';
import {
  RecipeSuggestionsDocument,
  type RecipeSuggestionsQuery,
} from '#features/recipes/hooks/useServerRecipeSuggestions.generated';
import { useToday } from '#hooks/app/useToday';
import type { StandDownOptions } from '#hooks/apollo/standDownOptions';
import { useDayConfirmedRead } from '#hooks/apollo/useDayConfirmedRead';
import { usePreservedValue } from '#hooks/utils/usePreservedValue';
import { useSelectedHomeId } from '#store/useAppStore';
import {
  apiDiets,
  apiIntolerances,
  toCatalogMatch,
  toCatalogRecipe,
  toRecipeSummary,
} from './recipeAnswers';

/** The server ranks one page; there is no later one to ask for. */
const SUGGESTION_COUNT = 20;

type RankedAnswer = RecipeSuggestionsQuery['recipeSuggestions'][number];

const suggestionOf = (
  answer: RankedAnswer,
  recipe: RecipeSummary,
  nameOf: ReadonlyMap<string, string>,
): RecipeSuggestion => {
  const [firstUsed] = answer.usedIngredients;
  return {
    recipe,
    coverage: answer.coveragePercent,
    missingIngredientCount: answer.missingIngredientCount,
    usedIngredientCount: answer.usedIngredients.length,
    firstUsedItemName: firstUsed?.item?.name ?? null,
    expiringItemNames: answer.expiringStacks.flatMap(
      stack => nameOf.get(stack.id) ?? [],
    ),
  };
};

/**
 * The server's suggestions from what the selected home holds (every pantry the
 * user may view when none is selected), in its order, each recipe the device
 * holds as its row and each expiring stack by the name its row holds. Not
 * `enabled`, it asks for nothing. The server screens the user's own
 * restrictions on its own; `shouldExcludeDietaryConflicts` adds the ones the home's
 * members share, so every surface asks for it.
 */
export function useSuggestionsRead(
  enabled: boolean,
  { fetchPolicy }: Pick<StandDownOptions, 'fetchPolicy'> = {},
) {
  const today = useToday();
  const homeId = useSelectedHomeId() ?? undefined;
  const dayRead = useDayConfirmedRead(
    enabled ? `${today}:${homeId ?? ''}` : null,
    fetchPolicy,
  );
  const { data, loading, error, refetch, variables } = useQuery(
    RecipeSuggestionsDocument,
    enabled
      ? {
          variables: {
            first: SUGGESTION_COUNT,
            today,
            homeId,
            shouldExcludeDietaryConflicts: true,
          },
          ...dayRead.policy,
        }
      : skipToken,
  );
  dayRead.markAnswered(
    data && !loading && !error
      ? `${variables.today}:${variables.homeId ?? ''}`
      : null,
  );
  // A failed ask answers `undefined`: the last answer for this day and home
  // stands until a new one, and never stands in for another home's.
  const ranked = usePreservedValue(
    data?.recipeSuggestions,
    undefined,
    `${today}:${homeId ?? ''}`,
  );
  const stacks = usePantryItems(
    (ranked ?? []).flatMap(answer =>
      answer.expiringStacks.map(stack => stack.id),
    ),
  );
  const nameOf = new Map(stacks.map(stack => [stack.id, stack.name]));
  // A recipe the device holds shows as its row; one it removed, nowhere.
  const recipes = new Map(
    useRowFirstRecipes<RecipeSummary>(
      (ranked ?? []).map(answer => toRecipeSummary(answer.recipe)),
      toRecipeSummary,
    ).map(recipe => [recipe.id, recipe]),
  );

  return {
    suggestions: (ranked ?? []).flatMap(answer => {
      const recipe = recipes.get(answer.recipe.id);
      return recipe ? [suggestionOf(answer, recipe, nameOf)] : [];
    }),
    loading: enabled && loading && !data,
    /** Some suggestion uses what the pantry holds; else they are only ideas. */
    fromPantry: (ranked ?? []).some(answer => answer.coveragePercent > 0),
    /** It answered with nothing, or could not answer: someone else may fill in. */
    unanswered: enabled && (ranked?.length === 0 || (!!error && !ranked)),
    refetch: async (): Promise<void> => {
      await refetch();
    },
  };
}

/** What discovery reads: what the pantry's items make, or ideas for an empty one. */
export type CatalogIdeasMode = 'pantry' | 'random' | 'none';

/** A page of catalog ideas, the same object while its answer is unchanged. */
interface CatalogIdeasPage {
  readonly results: readonly RecipeResult[];
  /** False when the catalog could not be asked: asking again may find more. */
  readonly isCatalogAvailable: boolean;
}

const DISCOVERY_FETCH_SIZE = 25;
const DISCOVERY_MAX_AGE_MS = 24 * 60 * 60 * 1000;

type MatchesAnswer =
  CatalogRecipesByIngredientsQuery['catalogRecipesByIngredients'];
type DrawAnswer = RandomCatalogRecipesQuery['randomCatalogRecipes'];

// The compiler keeps the page while Apollo hands back the same answer, so a
// list keyed on its page keeps its order and screenful across renders.
const pageOf = (answer: MatchesAnswer | DrawAnswer): CatalogIdeasPage => ({
  results:
    'matches' in answer
      ? answer.matches.map(
          (match): RecipeResult => ({
            source: 'pantry',
            match: toCatalogMatch(match),
          }),
        )
      : answer.recipes.map(
          (hit): RecipeResult => ({
            source: 'random',
            hit: toCatalogRecipe(hit),
          }),
        ),
  isCatalogAvailable: answer.isCatalogAvailable,
});

/**
 * Catalog recipes `ingredients` make, or random ones screened by `diet`: one
 * page from the API, read only in the mode asked for.
 */
export function useCatalogIdeas(
  mode: CatalogIdeasMode,
  ingredients: string[],
  diet: DiscoveryDiet | null,
) {
  const pantryVariables =
    mode === 'pantry'
      ? { ingredientNames: ingredients, first: DISCOVERY_FETCH_SIZE }
      : null;
  const pantryOptions = useCatalogReadOptions(
    CatalogRecipesByIngredientsDocument,
    pantryVariables,
    {
      field: 'catalogRecipesByIngredients',
      maxAgeMs: DISCOVERY_MAX_AGE_MS,
      pageOf: data => data.catalogRecipesByIngredients,
    },
  );
  const byIngredients = useQuery(
    CatalogRecipesByIngredientsDocument,
    pantryVariables
      ? { variables: pantryVariables, ...pantryOptions }
      : skipToken,
  );

  const randomVariables =
    mode === 'random' && diet
      ? {
          diets: apiDiets(diet.diets),
          intolerances: apiIntolerances(diet.intolerances),
          first: DISCOVERY_FETCH_SIZE,
        }
      : null;
  const randomOptions = useCatalogReadOptions(
    RandomCatalogRecipesDocument,
    randomVariables,
    {
      field: 'randomCatalogRecipes',
      maxAgeMs: DISCOVERY_MAX_AGE_MS,
      pageOf: data => data.randomCatalogRecipes,
    },
  );
  const random = useQuery(
    RandomCatalogRecipesDocument,
    randomVariables
      ? { variables: randomVariables, ...randomOptions }
      : skipToken,
  );

  // A skipped query keeps its last run's data, so only the current mode's is read.
  const answer =
    mode === 'pantry'
      ? byIngredients.data?.catalogRecipesByIngredients
      : mode === 'random'
      ? random.data?.randomCatalogRecipes
      : undefined;
  const active = mode === 'pantry' ? byIngredients : random;
  const error =
    mode === 'pantry'
      ? byIngredients.error
      : mode === 'random'
      ? random.error
      : undefined;

  return {
    page: answer ? pageOf(answer) : undefined,
    /** Asked, and nothing to show yet. */
    waiting: mode !== 'none' && active.loading && !active.data,
    failed: error !== undefined,
    refetch: async (): Promise<void> => {
      await active.refetch();
    },
  };
}
