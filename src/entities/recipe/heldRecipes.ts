import { and, asc, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { heldReplica } from '#replica/heldReplica';
import { holdsKind, scopesHeldOf } from '#replica/localReplica';
import { rowDb } from '#replica/rowDb';
import { REACH_TABLE, type RowStore } from '#replica/rowStore';
import { useRowRead, useTableRead } from '#replica/useLiveRows';
import {
  RECIPE_INGREDIENT_TABLE,
  RECIPE_TABLE,
  recipeIngredientRows,
  recipeReviewRows,
  recipeRows,
  type RecipeIngredientRow,
  type RecipeReviewRow,
  type RecipeRow,
} from './recipeRows.generated';
import {
  dismissedRecipeRows,
  SAVED_RECIPE_TABLE,
  savedRecipeRows,
  type SavedRecipeRow,
} from './savedRecipeRows.generated';
import { isBadlyRated, type NeverSuggestedReason } from './domain/ratings';
import { savedCardOf } from './savedRecipeCard';
import { ACCOUNT_TABLE } from '#entities/account/accountRows.generated';
import { mealPlanItemRows } from '#entities/mealPlan/mealPlanRows.generated';
import { mealTemplateItemRows } from '#entities/mealPlan/mealTemplateRows.generated';

// A position's kind is the feed's string.
const RECIPE_KIND: string = SyncScopeKind.Recipe;
const ACCOUNT_KIND: string = SyncScopeKind.User;
const NO_LINES: RecipeIngredientRow[] = [];

/** The recipes the device holds, by id: one of them with no row was removed. */
export const recipesHeldIn = (store: RowStore): ReadonlySet<string> =>
  scopesHeldOf(store, RECIPE_KIND, [RECIPE_TABLE.name]);

export const readRecipe = (store: RowStore, id: string): RecipeRow | null =>
  rowDb(store).select().from(recipeRows).where(eq(recipeRows.id, id)).get() ??
  null;

/** Every held recipe line that names a catalog item, the recipe's order kept. */
export const readItemLines = (store: RowStore): RecipeIngredientRow[] =>
  rowDb(store)
    .select()
    .from(recipeIngredientRows)
    .where(isNotNull(recipeIngredientRows.item))
    .orderBy(
      asc(recipeIngredientRows.recipeId),
      asc(recipeIngredientRows.sortOrder),
    )
    .all();

export const readRecipeLines = (
  store: RowStore,
  recipeId: string,
): RecipeIngredientRow[] =>
  rowDb(store)
    .select()
    .from(recipeIngredientRows)
    .where(eq(recipeIngredientRows.recipeId, recipeId))
    .orderBy(asc(recipeIngredientRows.sortOrder), asc(recipeIngredientRows.id))
    .all();

export const readReviews = (
  store: RowStore,
  recipeId: string,
): RecipeReviewRow[] =>
  rowDb(store)
    .select()
    .from(recipeReviewRows)
    .where(eq(recipeReviewRows.recipeId, recipeId))
    .orderBy(desc(recipeReviewRows.createdAt), asc(recipeReviewRows.id))
    .all();

export const readSaves = (store: RowStore): SavedRecipeRow[] =>
  rowDb(store)
    .select()
    .from(savedRecipeRows)
    .orderBy(desc(savedRecipeRows.createdAt), asc(savedRecipeRows.id))
    .all();

/**
 * The saves with their recipes' cards: a held recipe's row wins, else the copy
 * the save carries; a save of a recipe the device removed shows nowhere.
 */
export const readListedSaves = (store: RowStore): SavedRecipeRow[] => {
  const saves = readSaves(store);
  const ids = saves.map(save => save.recipeId);
  const recipes = new Map(
    (ids.length > 0
      ? rowDb(store)
          .select()
          .from(recipeRows)
          .where(inArray(recipeRows.id, ids))
          .all()
      : []
    ).map(row => [row.id, row]),
  );
  const scopes = recipesHeldIn(store);
  return saves.flatMap(save => {
    const recipe = recipes.get(save.recipeId);
    if (recipe) return [{ ...save, recipe: savedCardOf(recipe) }];
    // With no server to hold it, a recipe the phone lacks was removed.
    return store.ownsRows || scopes.has(save.recipeId) ? [] : [save];
  });
};

const readDismissed = (store: RowStore): string[] =>
  rowDb(store)
    .select({ recipeId: dismissedRecipeRows.recipeId })
    .from(dismissedRecipeRows)
    .all()
    .map(({ recipeId }) => recipeId);

/** The recipes the person rates badly, on their save or in their review. */
const readBadlyRated = (store: RowStore, userId: string): string[] => {
  const db = rowDb(store);
  return [
    ...db
      .select({
        recipeId: savedRecipeRows.recipeId,
        stars: savedRecipeRows.personalRating,
      })
      .from(savedRecipeRows)
      .all(),
    ...db
      .select({
        recipeId: recipeReviewRows.recipeId,
        stars: recipeReviewRows.rating,
      })
      .from(recipeReviewRows)
      .where(eq(recipeReviewRows.userId, userId))
      .all(),
  ].flatMap(({ recipeId, stars }) => (isBadlyRated(stars) ? [recipeId] : []));
};

/**
 * The recipes the server never suggests the person, as the device holds them:
 * those they dismissed, and those they rate badly.
 */
export const readNeverSuggested = (
  store: RowStore,
  userId: string,
): Set<string> =>
  new Set([...readDismissed(store), ...readBadlyRated(store, userId)]);

/** Why the server never suggests the person a recipe; a bad rating holds over a dismissal. */
export const readWhyNeverSuggested = (
  store: RowStore,
  userId: string,
  recipeId: string,
): NeverSuggestedReason | null => {
  if (readBadlyRated(store, userId).includes(recipeId)) return 'rated';
  return readDismissed(store).includes(recipeId) ? 'dismissed' : null;
};

/** A save with its recipe's row, its lines in order, and the person's review of it. */
export interface SavedRecipeRows {
  readonly save: SavedRecipeRow;
  readonly recipe: RecipeRow;
  readonly lines: readonly RecipeIngredientRow[];
  readonly ownReview: RecipeReviewRow | null;
}

/** The saves of the recipes the device holds, whole. */
export const readSavedWhole = (
  store: RowStore,
  userId: string,
): SavedRecipeRows[] => {
  const db = rowDb(store);
  const saves = readSaves(store);
  const ids = saves.map(save => save.recipeId);
  if (ids.length === 0) return [];
  const recipes = new Map(
    db
      .select()
      .from(recipeRows)
      .where(inArray(recipeRows.id, ids))
      .all()
      .map(row => [row.id, row]),
  );
  const lines = new Map<string, RecipeIngredientRow[]>();
  for (const line of db
    .select()
    .from(recipeIngredientRows)
    .where(inArray(recipeIngredientRows.recipeId, ids))
    .orderBy(asc(recipeIngredientRows.sortOrder), asc(recipeIngredientRows.id))
    .all()) {
    const ofRecipe = lines.get(line.recipeId);
    if (ofRecipe) ofRecipe.push(line);
    else lines.set(line.recipeId, [line]);
  }
  const reviews = new Map(
    db
      .select()
      .from(recipeReviewRows)
      .where(
        and(
          eq(recipeReviewRows.userId, userId),
          inArray(recipeReviewRows.recipeId, ids),
        ),
      )
      .all()
      .map(row => [row.recipeId, row]),
  );
  return saves.flatMap(save => {
    const recipe = recipes.get(save.recipeId);
    return recipe
      ? [
          {
            save,
            recipe,
            lines: lines.get(recipe.id) ?? NO_LINES,
            ownReview: reviews.get(recipe.id) ?? null,
          },
        ]
      : [];
  });
};

export const readSaveOf = (
  store: RowStore,
  recipeId: string,
): SavedRecipeRow | null =>
  rowDb(store)
    .select()
    .from(savedRecipeRows)
    .where(eq(savedRecipeRows.recipeId, recipeId))
    .get() ?? null;

/** Whether a meal plan or template the device holds names the recipe. */
const isPlanned = (store: RowStore, recipeId: string): boolean => {
  const db = rowDb(store);
  const onPlan = db
    .select({ id: mealPlanItemRows.id })
    .from(mealPlanItemRows)
    .where(eq(sql`json_extract(${mealPlanItemRows.recipe}, '$.id')`, recipeId))
    .get();
  return (
    !!onPlan ||
    !!db
      .select({ id: mealTemplateItemRows.id })
      .from(mealTemplateItemRows)
      .where(
        eq(sql`json_extract(${mealTemplateItemRows.recipe}, '$.id')`, recipeId),
      )
      .get()
  );
};

/**
 * A recipe no held plan or template names, which no first screen shows: the
 * feed reads it in the background, and until then its screens read it online.
 */
export const fillsLater = (store: RowStore, recipeId: string): boolean =>
  !isPlanned(store, recipeId);

export const readAuthored = (store: RowStore, userId: string): RecipeRow[] =>
  rowDb(store)
    .select()
    .from(recipeRows)
    .where(eq(recipeRows.createdById, userId))
    .orderBy(desc(recipeRows.publishedAt), asc(recipeRows.name))
    .all();

/**
 * Where the device stands on a recipe: its row, or none while its scope is
 * held, which a pending delete or the server's removal left; else `null`, an
 * online read's to answer.
 */
export type Standing<T> = { row: T } | 'removed' | null;

export const standingOf = <T>(
  row: T | null,
  id: string,
  held: ReadonlySet<string>,
): Standing<T> => (row ? { row } : held.has(id) ? 'removed' : null);

/**
 * The held recipe wins by id; an online answer fills only a recipe the device
 * does not hold, and one it removed shows nowhere (`null`).
 */
export const rowFirst = <T>(
  standing: Standing<T>,
  online: T | null | undefined,
): T | null | undefined =>
  standing === 'removed' ? null : standing ? standing.row : online;

/** Where the device stands on a recipe, for `rowFirst`. */
export const useRecipeStanding = (id: string | null): Standing<RecipeRow> =>
  useTableRead<Standing<RecipeRow>>(
    heldReplica(),
    RECIPE_TABLE.name,
    `standing:${id ?? ''}`,
    open =>
      id ? standingOf(readRecipe(open, id), id, recipesHeldIn(open)) : null,
    null,
  );

/** A recipe as the device holds it, with its lines in order. */
export function useHeldRecipe(id: string | null) {
  const store = heldReplica();
  const recipe = useRowRead(
    store,
    RECIPE_TABLE.name,
    id,
    'recipe',
    readRecipe,
    null,
  );
  const lines = useTableRead(
    store,
    RECIPE_INGREDIENT_TABLE.name,
    `lines:${id ?? ''}`,
    open => (id ? readRecipeLines(open, id) : NO_LINES),
    NO_LINES,
  );
  return { recipe, lines, standing: useRecipeStanding(id) };
}

/** Where the device stands on each of these recipes, by id (`rowFirst`). */
export function useRecipeStandings(
  ids: readonly string[],
): ReadonlyMap<string, Standing<RecipeRow>> {
  return useTableRead<ReadonlyMap<string, Standing<RecipeRow>>>(
    heldReplica(),
    RECIPE_TABLE.name,
    `standings:${ids.join(',')}`,
    open => {
      const rows = new Map(
        (ids.length > 0
          ? rowDb(open)
              .select()
              .from(recipeRows)
              .where(inArray(recipeRows.id, [...ids]))
              .all()
          : []
        ).map(row => [row.id, row]),
      );
      const scopes = recipesHeldIn(open);
      return new Map(
        ids.map(id => [id, standingOf(rows.get(id) ?? null, id, scopes)]),
      );
    },
    new Map(),
  );
}

/** Each recipe of `online` by id, the held row first; a removed one is dropped. */
export function useRowFirstRecipes<T extends { id: string }>(
  online: readonly T[],
  toRow: (row: RecipeRow) => T,
): T[] {
  const standings = useRecipeStandings(online.map(recipe => recipe.id));
  return online.flatMap(recipe => {
    const standing = standings.get(recipe.id) ?? null;
    const shown = rowFirst(
      standing && standing !== 'removed'
        ? { row: toRow(standing.row) }
        : standing,
      recipe,
    );
    return shown ? [shown] : [];
  });
}

/**
 * A recipe now, outside React, the held row first: its row and lines where
 * the device holds it, null where it removed it, else what `online` reads.
 */
export function rowFirstNow<T>(
  id: string,
  toRow: (row: RecipeRow, lines: RecipeIngredientRow[]) => T,
  online: () => T | null | undefined,
): T | null | undefined {
  const store = heldReplica();
  const standing = store
    ? standingOf(readRecipe(store, id), id, recipesHeldIn(store))
    : null;
  if (standing === null) return online();
  return rowFirst(
    standing === 'removed'
      ? standing
      : { row: toRow(standing.row, store ? readRecipeLines(store, id) : []) },
    undefined,
  );
}

/** Whether the device holds every recipe the person reaches. */
export const useHoldsRecipes = (): boolean =>
  useTableRead(
    heldReplica(),
    [RECIPE_TABLE.name, REACH_TABLE],
    'recipes-held',
    open => holdsKind(open, RECIPE_KIND, [RECIPE_TABLE.name]),
    false,
  );

/**
 * Whether the device holds the account, and with it every save. The account's
 * read lands its root row, so it is watched too: with no saves, nothing else
 * it watches moves.
 */
export const useHoldsSaves = (): boolean =>
  useTableRead(
    heldReplica(),
    [SAVED_RECIPE_TABLE.name, ACCOUNT_TABLE.name, REACH_TABLE],
    'saves-held',
    open => holdsKind(open, ACCOUNT_KIND, [SAVED_RECIPE_TABLE.name]),
    false,
  );

/** The person's save of a recipe, or null. */
export const useSaveOf = (recipeId: string | null): SavedRecipeRow | null =>
  useTableRead(
    heldReplica(),
    SAVED_RECIPE_TABLE.name,
    `save-of:${recipeId ?? ''}`,
    open => (recipeId ? readSaveOf(open, recipeId) : null),
    null,
  );

/** A recipe as the device holds it now, outside React. */
export const heldRecipe = (id: string): RecipeRow | null => {
  const store = heldReplica();
  return store ? readRecipe(store, id) : null;
};

/** A recipe's lines as the device holds them now, outside React. */
export const heldRecipeLines = (recipeId: string): RecipeIngredientRow[] => {
  const store = heldReplica();
  return store ? readRecipeLines(store, recipeId) : [];
};
