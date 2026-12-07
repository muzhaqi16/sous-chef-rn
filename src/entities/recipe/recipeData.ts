import { useApolloClient } from '@apollo/client/react';
import { useFragmentList } from '#hooks/apollo/useFragmentList';
import { heldReplica } from '#replica/heldReplica';
import { useTableRead } from '#replica/useLiveRows';
import type {
  IngredientUnit,
  RecipeLines,
  RecipeSummary,
  RecipeSummaryReading,
} from './domain/recipe';
import {
  readSaves,
  rowFirst,
  rowFirstNow,
  useRecipeStandings,
} from './heldRecipes';
import { UseRecipeSummaries_RecipeFragmentDoc } from './recipeData.generated';
import type { RecipeIngredientRow, RecipeRow } from './recipeRows.generated';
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

const unitOf = ({
  id,
  name,
  symbol,
  localizedSymbolForms: { one, other },
}: NonNullable<RecipeIngredientRow['unit']>): IngredientUnit => ({
  id,
  name,
  symbol,
  localizedSymbolForms: { one, other },
});

const linesOf = (
  recipe: RecipeRow,
  lines: readonly RecipeIngredientRow[],
): RecipeLines => ({
  id: recipe.id,
  name: recipe.name,
  servings: recipe.servings,
  lines: lines.map(line => ({
    id: line.id,
    name: line.name,
    quantity: line.quantity,
    unit: line.unit && unitOf(line.unit),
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
  rowFirstNow(recipeId, linesOf, () => undefined);
