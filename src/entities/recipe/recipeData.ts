import { useApolloClient } from '@apollo/client/react';
import { useFragmentList } from '#hooks/apollo/useFragmentList';
import { heldReplica } from '#replica/heldReplica';
import { type UnitIndex, unitIndexIn } from '#entities/unit/unitData';
import { heldEntry } from '#utils/heldEntry';
import { dedupeById } from '#utils/dedupeById';
import type { HeldItem } from '#domain/items/itemSuggestion';
import { useTableRead } from '#replica/useLiveRows';
import type {
  RecipeLines,
  RecipeSummary,
  RecipeSummaryReading,
} from './domain/recipe';
import {
  readAuthored,
  readItemLines,
  readSaves,
  rowFirst,
  rowFirstNow,
  useRecipeStandings,
} from './heldRecipes';
import { UseRecipeSummaries_RecipeFragmentDoc } from './recipeData.generated';
import {
  RECIPE_INGREDIENT_TABLE,
  RECIPE_TABLE,
  type RecipeIngredientRow,
  type RecipeRow,
} from './recipeRows.generated';
import { SAVED_RECIPE_TABLE } from './savedRecipeRows.generated';

/** The ids of the recipes the person saved. */
export const useSavedRecipeIds = (): ReadonlySet<string> =>
  useTableRead(
    heldReplica(),
    SAVED_RECIPE_TABLE.name,
    'saved-ids',
    open => new Set(readSaves(open).map(save => save.recipeId)),
    new Set<string>(),
  );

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

/**
 * A recipe as `useRecipeSummaries` names it, read now: for a handler naming a
 * recipe just picked or saved.
 */
export function useRecipeSummaryReader(): (id: string) => RecipeSummaryReading {
  const { cache } = useApolloClient();
  return id => {
    const held = rowFirstNow(id, summaryOf, () => undefined);
    if (held !== undefined) return { recipe: held, gone: held === null };
    const copy = cache.readFragment({
      fragment: UseRecipeSummaries_RecipeFragmentDoc,
      fragmentName: 'useRecipeSummaries_recipe',
      from: { __typename: 'Recipe', id },
    });
    return { recipe: copy && summaryOf(copy), gone: false };
  };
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
