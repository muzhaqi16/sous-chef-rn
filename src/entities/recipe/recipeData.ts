import type { ApolloCache } from '@apollo/client';
import { useApolloClient } from '@apollo/client/react';
import { useFragmentList } from '#hooks/apollo/useFragmentList';
import { heldReplica } from '#replica/heldReplica';
import { type UnitIndex, unitIndexIn } from '#entities/unit/unitData';
import { heldEntry } from '#utils/heldEntry';
import { dedupeById } from '#utils/dedupeById';
import type { HeldItem } from '#domain/items/itemSuggestion';
import { isPantryBasic } from '#domain/pantryBasics';
import { useTableRead } from '#replica/useLiveRows';
import { StoreDepartment } from '#graphql/generated/schemaTypes';
import type {
  DishLine,
  RecipeLines,
  RecipeSummary,
  RecipeSummaryReading,
  SavedDish,
} from './domain/recipe';
import type { NeverSuggestedReason } from './domain/ratings';
import {
  readAuthored,
  readItemLines,
  readNeverSuggested,
  readSavedWhole,
  readSaves,
  readWhyNeverSuggested,
  rowFirst,
  rowFirstNow,
  useRecipeStandings,
  type SavedRecipeRows,
} from './heldRecipes';
import { UseRecipeSummaries_RecipeFragmentDoc } from './recipeData.generated';
import {
  RECIPE_INGREDIENT_TABLE,
  RECIPE_REVIEW_TABLE,
  RECIPE_TABLE,
  type RecipeIngredientRow,
  type RecipeRow,
} from './recipeRows.generated';
import {
  DISMISSED_RECIPE_TABLE,
  SAVED_RECIPE_TABLE,
} from './savedRecipeRows.generated';

/** The ids of the recipes the person saved. */
export const useSavedRecipeIds = (): ReadonlySet<string> =>
  useTableRead(
    heldReplica(),
    SAVED_RECIPE_TABLE.name,
    'saved-ids',
    open => new Set(readSaves(open).map(save => save.recipeId)),
    new Set<string>(),
  );

const NONE: ReadonlySet<string> = new Set();

const NEVER_SUGGESTED_TABLES = [
  DISMISSED_RECIPE_TABLE.name,
  SAVED_RECIPE_TABLE.name,
  RECIPE_REVIEW_TABLE.name,
];

/**
 * The ids of the recipes never suggested to the person, on this device or
 * another: dismissed, or rated 1 or 2 on their save or in their review.
 */
export const useRecipesNeverSuggested = (
  userId: string | undefined,
): ReadonlySet<string> =>
  useTableRead(
    userId ? heldReplica() : null,
    NEVER_SUGGESTED_TABLES,
    `never-suggested:${userId ?? ''}`,
    open => readNeverSuggested(open, userId ?? ''),
    NONE,
  );

/** Why a recipe is one of `useRecipesNeverSuggested`; null when it is not. */
export const useWhyNeverSuggested = (
  userId: string | undefined,
  recipeId: string | undefined,
): NeverSuggestedReason | null =>
  useTableRead(
    userId && recipeId ? heldReplica() : null,
    NEVER_SUGGESTED_TABLES,
    `why-never-suggested:${userId ?? ''}:${recipeId ?? ''}`,
    open => readWhyNeverSuggested(open, userId ?? '', recipeId ?? ''),
    null,
  );

/** `useRecipesNeverSuggested`, read once outside React. */
export const recipesNeverSuggestedNow = (
  userId: string,
): ReadonlySet<string> => {
  const store = heldReplica();
  return store ? readNeverSuggested(store, userId) : NONE;
};

/** Whether the device holds a recipe the person wrote. */
export const useHasOwnRecipe = (userId: string | undefined): boolean =>
  useTableRead(
    userId ? heldReplica() : null,
    RECIPE_TABLE.name,
    `authored:${userId ?? ''}`,
    open => readAuthored(open, userId ?? '').length > 0,
    false,
  );

const summaryOf = ({
  id,
  name,
  imageUrl,
  servings,
  totalTimeMinutes,
}: RecipeSummary): RecipeSummary => ({
  id,
  name,
  imageUrl,
  servings,
  totalTimeMinutes,
});

const linesOf = (
  recipe: RecipeRow,
  lines: readonly RecipeIngredientRow[],
  units: UnitIndex,
): RecipeLines => ({
  id: recipe.id,
  name: recipe.name,
  servings: recipe.servings,
  lines: lines.map(line => ({
    id: line.id,
    name: line.name,
    quantity: line.quantity?.value ?? null,
    unit: heldEntry(units, line.quantity?.unit),
    isOptional: line.isOptional,
    isBasic: isPantryBasic(line),
    item: line.item && { id: line.item.id },
  })),
});

/**
 * These recipes by position, each by its held row, else by the copy a pick or
 * an online read left in the cache; `gone` once the device removed it.
 */
export function useRecipeSummaries(
  ids: readonly string[],
): readonly RecipeSummaryReading[] {
  const standings = useRecipeStandings(ids);
  const cached = useFragmentList({
    fragment: UseRecipeSummaries_RecipeFragmentDoc,
    fragmentName: 'useRecipeSummaries_recipe',
    from: ids.map((id): { __typename: 'Recipe'; id: string } => ({
      __typename: 'Recipe',
      id,
    })),
  });
  return ids.map((id, at) => {
    const standing = standings.get(id) ?? null;
    const copy = cached[at];
    const recipe = rowFirst<RecipeSummary>(
      standing && standing !== 'removed'
        ? { row: summaryOf(standing.row) }
        : standing,
      copy && summaryOf(copy),
    );
    return { recipe: recipe ?? null, gone: standing === 'removed' };
  });
}

/** Keeps a recipe's card for `useRecipeSummaries` until its row is held. */
export function keepRecipeCard(
  cache: ApolloCache,
  card: RecipeSummary & { readonly version: number },
): void {
  cache.writeFragment({
    fragment: UseRecipeSummaries_RecipeFragmentDoc,
    fragmentName: 'useRecipeSummaries_recipe',
    data: { __typename: 'Recipe', version: card.version, ...summaryOf(card) },
  });
}

/** A recipe as `useRecipeSummaries` names it, read now, outside React. */
export function recipeSummaryNow(
  cache: ApolloCache,
  id: string,
): RecipeSummaryReading {
  const held = rowFirstNow(id, summaryOf, () => undefined);
  if (held !== undefined) return { recipe: held, gone: held === null };
  const copy = cache.readFragment({
    fragment: UseRecipeSummaries_RecipeFragmentDoc,
    fragmentName: 'useRecipeSummaries_recipe',
    from: { __typename: 'Recipe', id },
  });
  return { recipe: copy && summaryOf(copy), gone: false };
}

/** `recipeSummaryNow`, for a handler naming a recipe just picked or saved. */
export function useRecipeSummaryReader(): (id: string) => RecipeSummaryReading {
  const { cache } = useApolloClient();
  return id => recipeSummaryNow(cache, id);
}

/**
 * A recipe's lines as the device holds them now, outside React: undefined
 * before the feed reads it, null once the device removed it.
 */
export const heldRecipeLinesNow = (
  recipeId: string,
): RecipeLines | null | undefined =>
  rowFirstNow(
    recipeId,
    (recipe, lines) => linesOf(recipe, lines, unitIndexIn(heldReplica())),
    () => undefined,
  );

/** An ingredient's item and the kinds it belongs to, as a row or a read states them. */
interface KindedItem {
  readonly id: string;
  readonly storeDepartment: StoreDepartment;
}

/** A recipe line as choosing what to cook reads it, from its row or a read. */
export const dishLineOf = ({
  isOptional,
  item,
}: {
  readonly isOptional: boolean;
  readonly item:
    | (KindedItem & { readonly ancestors: readonly KindedItem[] })
    | null;
}): DishLine => ({
  isOptional,
  item: item && {
    id: item.id,
    broaderFoodIds: item.ancestors.map(({ id }) => id),
    // Frozen shrimp is a kind of shrimp, whichever department sells it.
    isMeatOrFish: [item, ...item.ancestors].some(
      ({ storeDepartment }) => storeDepartment === StoreDepartment.MeatSeafood,
    ),
  },
});

const NO_DISH_LINES: readonly DishLine[] = [];

/** A recipe's lines in order, read now; none for one the device does not hold. */
export const dishLinesNow = (recipeId: string): readonly DishLine[] =>
  rowFirstNow(
    recipeId,
    (_recipe, lines) => lines.map(dishLineOf),
    () => undefined,
  ) ?? NO_DISH_LINES;

const savedDishOf = ({
  save,
  recipe,
  lines,
  ownReview,
}: SavedRecipeRows): SavedDish => ({
  recipe: summaryOf(recipe),
  category: recipe.statedCategory,
  diets: recipe.diets,
  intolerances: recipe.intolerances,
  catalogScore: recipe.catalogScore,
  likes: recipe.likes,
  averageRating: recipe.averageRating,
  totalReviews: recipe.totalReviews,
  personalRating: save.personalRating,
  ownReviewRating: ownReview?.rating ?? null,
  cookedCount: save.cookedCount,
  lastCookedAt: save.lastCookedAt,
  lines: lines.map(line => ({
    ...dishLineOf(line),
    isBasic: isPantryBasic(line),
  })),
});

/**
 * The person's saved recipes as the device holds them now, outside React; one
 * whose recipe the feed has not read yet is left out.
 */
export const savedDishesNow = (userId: string): readonly SavedDish[] => {
  const store = heldReplica();
  return store ? readSavedWhole(store, userId).map(savedDishOf) : [];
};

const NO_HELD_ITEMS: readonly HeldItem[] = [];

/**
 * Each catalog item the held recipe lines name, once: what an item picker
 * offers offline. A recipe's unit is a cooking measure, not one an add is
 * held in, so none is offered.
 */
export const useRecipeLineItems = (): readonly HeldItem[] =>
  useTableRead(
    heldReplica(),
    RECIPE_INGREDIENT_TABLE.name,
    'recipeLineItems',
    store =>
      dedupeById(
        readItemLines(store).flatMap(({ item }): HeldItem[] =>
          item
            ? [
                {
                  id: item.id,
                  name: item.name,
                  imageUrl: item.imageUrl,
                  unit: null,
                  brand: null,
                  category: null,
                },
              ]
            : [],
        ),
      ),
    NO_HELD_ITEMS,
  );
