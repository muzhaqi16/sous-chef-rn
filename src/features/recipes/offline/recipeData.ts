import {
  skipToken,
  useApolloClient,
  useFragment,
  useQuery,
} from '@apollo/client/react';
import { useEffect, useEffectEvent, useRef, useSyncExternalStore } from 'react';
import { feedEngine } from '#apollo/feed/feedEngine';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { recipeNutrientsOf } from '#domain/nutrition';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import type {
  Recipe,
  RecipeCard,
  RecipeIngredient,
  RecipeListing,
  SavedRecipe,
  SavedRecipeListing,
} from '#entities/recipe/domain/recipe';
import {
  RecipeIngredient_RowFragmentDoc,
  Recipe_RowFragmentDoc,
} from '#entities/recipe/recipe.generated';
import {
  readAuthored,
  readListedSaves,
  rowFirst,
  rowFirstNow,
  useHeldRecipe,
  useHoldsRecipes,
  useHoldsSaves,
  useSaveOf,
} from '#entities/recipe/heldRecipes';
import {
  RECIPE_TABLE,
  type RecipeFields,
  type RecipeIngredientFields,
} from '#entities/recipe/recipeRows.generated';
import {
  SAVED_RECIPE_TABLE,
  type SavedRecipeRow,
} from '#entities/recipe/savedRecipeRows.generated';
import {
  savedCardOf,
  type SavedRecipeCopy,
} from '#entities/recipe/savedRecipeCard';
import {
  GetRecipeDocument,
  RecipeFiguresDocument,
} from '#features/recipes/graphql/recipe.generated';
import {
  UseRecipeData_HeldRecipeFragmentDoc,
  UseRecipeData_RecipeFragmentDoc,
  UseRecipeData_RecipeIngredientFragmentDoc,
  type UseRecipeData_RecipeIngredientFragment,
} from '#features/recipes/hooks/useRecipeData.generated';
import {
  addRecipeToFavoritesWrite,
  type SaveToFavoritesOptions,
} from '#features/recipes/offline/localWrites';
import {
  Diet,
  Intolerance,
  SyncScopeKind,
} from '#graphql/generated/schemaTypes';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { usePreservedValue } from '#hooks/utils/usePreservedValue';
import { useFragmentList } from '#hooks/apollo/useFragmentList';
import { useTranslation } from '#i18n';
import { heldReplica } from '#replica/heldReplica';
import { positionOf, subscribeToPositions } from '#replica/feedPositions';
import { mapRows, NO_MAPPED_ROWS, type MappedRows } from '#replica/mapRows';
import { useTableRead } from '#replica/useLiveRows';
import { type UnitIndex, useUnitIndex } from '#entities/unit/unitData';
import { heldEntry } from '#utils/heldEntry';
import { extractNodes } from '#utils/connectionUtils';
import { generateEntityId } from '#utils/generateEntityId';
import { moneyOf } from '#entities/currency/moneyData';

/** What only the server works out for a line: none until it answers. */
type LineFigures = Pick<
  UseRecipeData_RecipeIngredientFragment,
  'estimatedTotal' | 'convertedQuantity'
>;

/** A recipe's line as its screens show it: the row, with the server's figures. */
type FiguredLine = RecipeIngredientFields & LineFigures;

const NO_FIGURES: LineFigures = {
  estimatedTotal: null,
  convertedQuantity: null,
};

/**
 * A recipe row first: a held recipe's row and lines win by id, one the device
 * removed is `null`, and `GetRecipe` answers one no held scope reaches. Beside
 * a held one `RecipeFigures` brings only what the server works out. The
 * person's save is always the device's.
 */
export function useRecipeRows(recipeId: string | undefined) {
  const held = useHeldRecipe(recipeId ?? null);
  const onDevice = held.standing !== null;
  // One page is the whole list: a recipe holds no more ingredients than it.
  const variables = recipeId
    ? {
        variables: {
          id: recipeId,
          ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE,
        },
      }
    : null;
  const query = useQuery(
    GetRecipeDocument,
    variables && !onDevice ? variables : skipToken,
  );
  const figuresQuery = useQuery(
    RecipeFiguresDocument,
    variables && onDevice ? variables : skipToken,
  );
  // A line with no figures shows none: nothing here reads as an empty answer.
  useApolloErrorLogger(RecipeFiguresDocument, figuresQuery.error);
  // The server works the figures out from the scope's rows, so each pull that
  // moves the scope asks for them again: a catalog fetch's prices land so.
  const cursor = useSyncExternalStore(subscribeToPositions, () =>
    recipeId ? positionOf(recipeId)?.cursor : undefined,
  );
  const refigure = useEffectEvent(() => {
    void figuresQuery.refetch().catch(() => null);
  });
  const figuredAt = useRef({ recipeId, cursor });
  useEffect(() => {
    const before = figuredAt.current;
    figuredAt.current = { recipeId, cursor };
    if (before.recipeId !== recipeId || !before.cursor || !cursor) return;
    if (before.cursor !== cursor) refigure();
  }, [recipeId, cursor]);
  // `skipToken` keeps the last run's variables, data and error: a result for
  // another recipe is not this one's.
  const current = !!recipeId && query.variables.id === recipeId;
  // A read again that fails keeps the last answer on screen.
  const data = usePreservedValue(
    current ? query.data : undefined,
    undefined,
    recipeId ?? '',
  );
  const figuresData = usePreservedValue(
    recipeId && figuresQuery.variables.id === recipeId
      ? figuresQuery.data
      : undefined,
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
  const figuredNodes = onDevice
    ? extractNodes(figuresData?.recipe?.ingredientsConnection)
    : nodes;
  const lineFigures = useFragmentList({
    fragment: UseRecipeData_RecipeIngredientFragmentDoc,
    fragmentName: 'useRecipeData_recipeIngredient',
    from: figuredNodes,
  });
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

  const savedDetails: SavedRecipeRow | null = useSaveOf(recipeId ?? null);
  const online: RecipeFields | undefined = answeredRow.complete
    ? answeredRow.data
    : undefined;
  const recipe = rowFirst<RecipeFields>(held.standing, online);
  const figures = new Map<string, LineFigures>();
  figuredNodes.forEach(({ id }, index) => {
    const line = lineFigures[index];
    if (!line) return;
    const { estimatedTotal, convertedQuantity } = line;
    figures.set(id, { estimatedTotal, convertedQuantity });
  });
  const rowLines: readonly RecipeIngredientFields[] = onDevice
    ? held.lines
    : answeredLines.flatMap(line => line ?? []);
  const lines: FiguredLine[] = rowLines.map(line => ({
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
        await Promise.all([
          feedEngine.whenSettled(),
          figuresQuery.refetch().catch(() => null),
        ]);
        return true;
      }
      const read = await query.refetch().catch(() => null);
      return !!read && !read.error;
    },
  };
}

const toRecipe = (row: RecipeFields): Recipe => ({
  id: row.id,
  name: row.name,
  description: row.description,
  imageUrl: row.imageUrl,
  servings: row.servings,
  prepTimeMinutes: row.prepTimeMinutes,
  cookTimeMinutes: row.cookTimeMinutes,
  totalTimeMinutes: row.totalTimeMinutes,
  healthScore: row.healthScore,
  caloriesPerServing: row.caloriesPerServing,
  nutritionPerServing:
    row.nutritionPerServing && recipeNutrientsOf(row.nutritionPerServing),
  instructions: row.instructions.map(({ number, text }) => ({ number, text })),
  tips: row.tips,
  tags: row.tags,
  videoUrl: row.videoUrl,
  isVegetarian: row.diets.includes(Diet.Vegetarian),
  isVegan: row.diets.includes(Diet.Vegan),
  isGlutenFree: row.diets.includes(Diet.GlutenFree),
  isDairyFree: row.freeOf.includes(Intolerance.Dairy),
  sourceName: row.sourceName,
  sourceUrl: row.sourceUrl,
  originalAuthor: row.originalAuthor,
  dataAttributions: row.dataAttributions,
  isCatalog: row.isExternal,
  catalogFetch: row.sourceMapping?.syncStatus ?? null,
  createdBy: row.createdBy ? { id: row.createdBy.id } : null,
  forkedFromName: row.forkedFrom?.name ?? null,
  status: row.status,
  reviewNote: row.reviewNote,
  hasPendingRevision: !!row.pendingRevision,
  latestRevision: row.latestRevision
    ? {
        status: row.latestRevision.status,
        reviewNote: row.latestRevision.reviewNote,
      }
    : null,
  averageRating: row.averageRating,
  totalReviews: row.totalReviews,
  rating1Count: row.rating1Count,
  rating2Count: row.rating2Count,
  rating3Count: row.rating3Count,
  rating4Count: row.rating4Count,
  rating5Count: row.rating5Count,
});

const toRecipeIngredient = (
  line: FiguredLine,
  units: UnitIndex,
): RecipeIngredient => ({
  id: line.id,
  name: line.name,
  quantity: line.quantity?.value ?? null,
  unit: heldEntry(units, line.quantity?.unit),
  isOptional: line.isOptional,
  originalText: line.originalText,
  item: line.item ? { id: line.item.id } : null,
  imageUrl: line.imageUrl ?? line.item?.imageUrl ?? null,
  estimatedPrice: line.estimatedTotal && moneyOf(line.estimatedTotal),
  convertedQuantity: convertedIn(line.convertedQuantity, units),
});

/** An amount in the reader's own system, in a unit the device holds. */
const convertedIn = (
  converted: FiguredLine['convertedQuantity'],
  units: UnitIndex,
): RecipeIngredient['convertedQuantity'] => {
  const unit = converted && units.get(converted.unit.id);
  return converted && unit ? { value: converted.value, unit } : null;
};

const toSavedRecipe = (row: SavedRecipeRow): SavedRecipe => ({
  id: row.id,
  recipeId: row.recipeId,
  folder: row.folder,
  tags: row.tags,
  notes: row.notes,
  personalRating: row.personalRating,
  cookedCount: row.cookedCount,
  lastCookedAt: row.lastCookedAt,
});

const toRecipeCard = (card: SavedRecipeCopy): RecipeCard => ({
  id: card.id,
  name: card.name,
  description: card.description,
  imageUrl: card.imageUrl,
  servings: card.servings,
  prepTimeMinutes: card.prepTimeMinutes,
  cookTimeMinutes: card.cookTimeMinutes,
  totalTimeMinutes: card.totalTimeMinutes,
});

const toSavedRecipeListing = (row: SavedRecipeRow): SavedRecipeListing => ({
  ...toSavedRecipe(row),
  recipe: row.recipe ? toRecipeCard(row.recipe) : null,
});

/**
 * The person's saves, newest first, each with its recipe's card; undefined
 * until the account is held. A save keeps its value while its row is unchanged.
 */
export function useSavedRecipeList():
  | readonly SavedRecipeListing[]
  | undefined {
  const held = useHoldsSaves();
  const saves = useTableRead<MappedRows<SavedRecipeListing>>(
    held ? heldReplica() : null,
    [SAVED_RECIPE_TABLE.name, RECIPE_TABLE.name],
    'saveListings',
    (store, previous) =>
      mapRows(readListedSaves(store), previous, toSavedRecipeListing),
    NO_MAPPED_ROWS,
  );
  return held ? saves.values : undefined;
}

/**
 * The recipes the person wrote that the device holds, newest published first,
 * and whether it holds every recipe they reach (`whole`): the rest are read in
 * the background meanwhile. A recipe keeps its value while its row is unchanged.
 */
export function useAuthoredRecipeList(userId: string | null): {
  readonly authored: readonly Recipe[] | undefined;
  readonly whole: boolean;
} {
  const whole = useHoldsRecipes();
  const authored = useTableRead<MappedRows<Recipe> | undefined>(
    userId ? heldReplica() : null,
    RECIPE_TABLE.name,
    `authoredRecipes:${userId ?? ''}`,
    (store, previous) =>
      mapRows(userId ? readAuthored(store, userId) : [], previous, toRecipe),
    undefined,
  );
  return { authored: authored?.values, whole };
}

/**
 * A recipe as its screens show it, held row first (`useRecipeRows`):
 * `recipe` is `null` where the device removed it and `undefined` until it is
 * read; `listed` is what a list showed of one not read.
 */
export function useRecipeRead(recipeId: string | undefined) {
  const rows = useRecipeRows(recipeId);
  const units = useUnitIndex();
  const recipe: Recipe | null | undefined = rows.recipe
    ? toRecipe(rows.recipe)
    : rows.recipe;
  const listed: RecipeListing | null | undefined = rows.listed;
  const lines: RecipeIngredient[] = rows.lines.map(line =>
    toRecipeIngredient(line, units),
  );
  const saved: SavedRecipe | null = rows.savedDetails
    ? toSavedRecipe(rows.savedDetails)
    : null;
  return {
    recipe,
    listed,
    lines,
    linesUnread: rows.linesUnread,
    saved,
    loading: rows.loading,
    error: rows.error,
    refetch: rows.refetch,
  };
}

/**
 * Saves a recipe to the person's collection, with the card the Saved list
 * shows: the held row's, else what Apollo's cache holds whole of one read
 * online. It shows at once and is sent until the server answers; a refusal
 * takes it back and says so. Resolves whether it stands.
 */
export function useSaveRecipe() {
  const { t } = useTranslation();
  const { cache } = useApolloClient();
  const favorite = useLocalWrite(addRecipeToFavoritesWrite, {
    fallback: t('recipes.saveRecipeFailed'),
    present: 'toast',
  });

  const save = async (
    recipeId: string,
    options: SaveToFavoritesOptions,
  ): Promise<boolean> => {
    const card = rowFirstNow(recipeId, savedCardOf, () => {
      const online = cache.readFragment({
        fragment: Recipe_RowFragmentDoc,
        fragmentName: 'recipe_row',
        from: { __typename: 'Recipe', id: recipeId },
      });
      return online ? savedCardOf(online) : null;
    });
    // The save's permanent id is minted here, so an online create and a
    // queued replay converge on one row.
    const settled = await favorite.send(
      {
        input: {
          id: generateEntityId(),
          recipeId,
          folder: options.folder,
          tags: options.tags,
          notes: options.notes,
        },
      },
      { options, card, now: new Date().toISOString() },
    );
    return !settled.failure;
  };

  return { save };
}
