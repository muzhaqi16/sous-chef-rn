import { skipToken, useFragment, useQuery } from '@apollo/client/react';
import { feedEngine } from '#apollo/feed/feedEngine';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import {
  RecipeIngredient_RowFragmentDoc,
  Recipe_RowFragmentDoc,
} from '#entities/recipe/recipe.generated';
import {
  rowFirst,
  useHeldRecipe,
  useSaveOf,
} from '#entities/recipe/heldRecipes';
import type {
  RecipeFields,
  RecipeIngredientFields,
} from '#entities/recipe/recipeRows.generated';
import type { SavedRecipeRow } from '#entities/recipe/savedRecipeRows.generated';
import { GetRecipeDocument } from '#features/recipes/graphql/recipe.generated';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { usePreservedQueryData } from '#hooks/apollo/usePreservedQueryData';
import { useFragmentList } from '#hooks/apollo/useFragmentList';
import { extractNodes } from '#utils/connectionUtils';
import {
  UseRecipeData_HeldRecipeFragmentDoc,
  UseRecipeData_RecipeFragmentDoc,
  type UseRecipeData_RecipeFragment,
} from './useRecipeData.generated';

type AnsweredLine = NonNullable<
  UseRecipeData_RecipeFragment['ingredientsConnection']['edges'][number]['node']
>;

/** What only the server works out for a line: none until it answers. */
type LineFigures = Pick<AnsweredLine, 'estimatedPrice' | 'convertedQuantity'>;

/** A recipe's line as its screens show it: the row, with the server's figures. */
export type DisplayIngredient = RecipeIngredientFields & LineFigures;

/** What a list shows of a recipe. */
type RecipeListing = Pick<RecipeFields, 'name' | 'imageUrl'>;

/** The person's save of a recipe, from the device; null when unsaved. */
export type RecipeSavedDetails = SavedRecipeRow | null;

const NO_FIGURES: LineFigures = {
  estimatedPrice: null,
  convertedQuantity: null,
};

/**
 * A recipe row first: a held recipe's row and lines win by id, one the device
 * removed is `null`, and `GetRecipe` answers one no held scope reaches. Beside
 * a held one it still brings what only the server works out. The person's
 * save is always the device's.
 */
export function useRecipeRows(recipeId: string | undefined) {
  // One page is the whole list: a recipe holds no more ingredients than it.
  const query = useQuery(
    GetRecipeDocument,
    recipeId
      ? {
          variables: {
            id: recipeId,
            ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE,
          },
        }
      : skipToken,
  );
  // `skipToken` keeps the last run's variables, data and error: a result for
  // another recipe is not this one's.
  const current = !!recipeId && query.variables.id === recipeId;
  // A read again that fails keeps the last answer on screen.
  const data = usePreservedQueryData(
    current ? query.data : undefined,
    undefined,
    recipeId ?? '',
  );
  // Live: a save changes only fields behind the query's mask, which leaves
  // `data.recipe` the same object.
  const answered = useFragment({
    fragment: UseRecipeData_RecipeFragmentDoc,
    fragmentName: 'useRecipeData_recipe',
    from: data?.recipe ?? null,
  });
  const answer = answered.complete ? answered.data : undefined;
  const answeredRow = useFragment({
    fragment: Recipe_RowFragmentDoc,
    fragmentName: 'recipe_row',
    from: answer ?? null,
  });
  const nodes = extractNodes(answer?.ingredientsConnection);
  const answeredLines = useFragmentList({
    fragment: RecipeIngredient_RowFragmentDoc,
    fragmentName: 'recipeIngredient_row',
    from: nodes,
  });

  // What a list or a planned meal cached of one no held scope reaches.
  const listedAnswer = useFragment({
    fragment: UseRecipeData_HeldRecipeFragmentDoc,
    fragmentName: 'useRecipeData_heldRecipe',
    from: recipeId ? { __typename: 'Recipe', id: recipeId } : null,
  });

  const held = useHeldRecipe(recipeId ?? null);
  const savedDetails: RecipeSavedDetails = useSaveOf(recipeId ?? null);
  const onDevice = held.standing !== null;
  const online: RecipeFields | undefined = answeredRow.complete
    ? answeredRow.data
    : undefined;
  const recipe = rowFirst<RecipeFields>(held.standing, online);
  const figures = new Map(
    nodes.map(({ id, estimatedPrice, convertedQuantity }) => [
      id,
      { estimatedPrice, convertedQuantity },
    ]),
  );
  const rowLines: readonly RecipeIngredientFields[] = onDevice
    ? held.lines
    : answeredLines.flatMap(line => line ?? []);
  const lines: DisplayIngredient[] = rowLines.map(line => ({
    ...line,
    ...(figures.get(line.id) ?? NO_FIGURES),
  }));

  return {
    recipe,
    /** What a list showed of it: all an offline screen has of one not held. */
    listed: rowFirst<RecipeListing>(
      held.standing,
      listedAnswer.complete ? listedAnswer.data : undefined,
    ),
    lines,
    /** The device has part of the list: a recipe over the ingredient limit. */
    linesUnread:
      !onDevice && !!answer?.ingredientsConnection.pageInfo.hasNextPage,
    savedDetails,
    /** The online read is in flight, for a recipe the device does not hold. */
    loading: query.loading && recipe === undefined,
    error: current ? query.error : undefined,
    /**
     * Settles once the recipe is read again: a held one's scope by the feed,
     * and the online answer. True when there is a recipe read since.
     */
    refetch: async (): Promise<boolean> => {
      if (!recipeId) return false;
      if (onDevice) {
        feedEngine.refresh(SyncScopeKind.Recipe, recipeId);
        await feedEngine.whenSettled();
      }
      const read = await query.refetch().catch(() => null);
      return onDevice || (!!read && !read.error);
    },
  };
}
