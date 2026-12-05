import { asc, desc, eq, inArray } from 'drizzle-orm';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { heldReplica } from '#replica/heldReplica';
import { scopesReadOf, holdsKind, REACH_TABLE } from '#replica/localReplica';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { useRowRead, useTableRead } from '#replica/useLiveRows';
import {
  RECIPE_INGREDIENT_TABLE,
  RECIPE_REVIEW_TABLE,
  RECIPE_TABLE,
  recipeIngredientRows,
  recipeReviewRows,
  recipeRows,
  type RecipeIngredientRow,
  type RecipeReviewRow,
  type RecipeRow,
} from './recipeRows.generated';
import {
  REVIEW_HELPFUL_TABLE,
  SAVED_RECIPE_TABLE,
  reviewHelpfulRows,
  savedRecipeRows,
  type SavedRecipeRow,
} from './savedRecipeRows.generated';
import { savedCardOf } from './savedRecipeCard';

// A position's kind is the feed's string.
const RECIPE_KIND: string = SyncScopeKind.Recipe;
const ACCOUNT_KIND: string = SyncScopeKind.User;
const NO_LINES: RecipeIngredientRow[] = [];
const NO_SAVES: SavedRecipeRow[] = [];

export const readRecipe = (store: RowStore, id: string): RecipeRow | null =>
  rowDb(store).select().from(recipeRows).where(eq(recipeRows.id, id)).get() ??
  null;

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

const readReviews = (store: RowStore, recipeId: string): RecipeReviewRow[] =>
  rowDb(store)
    .select()
    .from(recipeReviewRows)
    .where(eq(recipeReviewRows.recipeId, recipeId))
    .orderBy(desc(recipeReviewRows.createdAt), asc(recipeReviewRows.id))
    .all();

const readSaves = (store: RowStore): SavedRecipeRow[] =>
  rowDb(store)
    .select()
    .from(savedRecipeRows)
    .orderBy(desc(savedRecipeRows.createdAt), asc(savedRecipeRows.id))
    .all();

/**
 * The saves with their recipes' cards: a held recipe's row wins, else the copy
 * the save carries; a save of a recipe the device removed shows nowhere.
 */
const readListedSaves = (store: RowStore): SavedRecipeRow[] => {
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
  const scopes = scopesReadOf(store, RECIPE_KIND);
  return saves.flatMap(save => {
    const recipe = recipes.get(save.recipeId);
    if (recipe) return [{ ...save, recipe: savedCardOf(recipe) }];
    return scopes.has(save.recipeId) ? [] : [save];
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

const readAuthored = (store: RowStore, userId: string): RecipeRow[] =>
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
type Standing<T> = { row: T } | 'removed' | null;

const standingOf = <T>(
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
      id
        ? standingOf(readRecipe(open, id), id, scopesReadOf(open, RECIPE_KIND))
        : null,
    null,
  );

/** A recipe as the device holds it, with its lines in order. */
export function useHeldRecipe(id: string | null) {
  const store = heldReplica();
  const recipe = useRowRead(store, RECIPE_TABLE.name, id, readRecipe, null);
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
      const scopes = scopesReadOf(open, RECIPE_KIND);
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
    ? standingOf(readRecipe(store, id), id, scopesReadOf(store, RECIPE_KIND))
    : null;
  if (standing === null) return online();
  return rowFirst(
    standing === 'removed'
      ? standing
      : { row: toRow(standing.row, store ? readRecipeLines(store, id) : []) },
    undefined,
  );
}

/** The recipes the person wrote, from the device; undefined until held. */
export function useAuthoredRecipes(userId: string | null) {
  const store = heldReplica();
  const held = useTableRead(
    store,
    [RECIPE_TABLE.name, REACH_TABLE],
    'recipes-held',
    open => holdsKind(open, RECIPE_KIND),
    false,
  );
  return useTableRead<RecipeRow[] | undefined>(
    held && userId ? store : null,
    RECIPE_TABLE.name,
    `authored:${userId ?? ''}`,
    open => (userId ? readAuthored(open, userId) : []),
    undefined,
  );
}

/**
 * The person's saves, newest first, each with its recipe's card; undefined
 * until the account is held.
 */
export function useHeldSaves(): SavedRecipeRow[] | undefined {
  const store = heldReplica();
  const held = useTableRead(
    store,
    [SAVED_RECIPE_TABLE.name, REACH_TABLE],
    'saves-held',
    open => holdsKind(open, ACCOUNT_KIND),
    false,
  );
  const saves = useTableRead(
    held ? store : null,
    [SAVED_RECIPE_TABLE.name, RECIPE_TABLE.name],
    'saves',
    readListedSaves,
    NO_SAVES,
  );
  return held ? saves : undefined;
}

/** The person's save of a recipe, or null. */
export const useSaveOf = (recipeId: string | null): SavedRecipeRow | null =>
  useTableRead(
    heldReplica(),
    SAVED_RECIPE_TABLE.name,
    `save-of:${recipeId ?? ''}`,
    open => (recipeId ? readSaveOf(open, recipeId) : null),
    null,
  );

/** The ids of the recipes the person saved. */
export const useSavedRecipeIds = (): ReadonlySet<string> =>
  useTableRead(
    heldReplica(),
    SAVED_RECIPE_TABLE.name,
    'saved-ids',
    open => new Set(readSaves(open).map(save => save.recipeId)),
    new Set<string>(),
  );

/**
 * A recipe's reviews where the device holds it, newest first: its scope holds
 * every review the server counts. Else the online read's to answer
 * (`rowFirst`). With the reviews the person voted helpful.
 */
export function useHeldReviews(recipeId: string | null) {
  const store = heldReplica();
  const standing = useTableRead<Standing<RecipeReviewRow[]>>(
    store,
    [RECIPE_TABLE.name, RECIPE_REVIEW_TABLE.name],
    `reviews:${recipeId ?? ''}`,
    open =>
      recipeId
        ? standingOf(
            readRecipe(open, recipeId) ? readReviews(open, recipeId) : null,
            recipeId,
            scopesReadOf(open, RECIPE_KIND),
          )
        : null,
    null,
  );
  const voted = useTableRead<ReadonlySet<string>>(
    store,
    REVIEW_HELPFUL_TABLE.name,
    'voted',
    open =>
      new Set(
        rowDb(open)
          .select()
          .from(reviewHelpfulRows)
          .where(eq(reviewHelpfulRows.isHelpful, true))
          .all()
          .map(vote => vote.reviewId),
      ),
    new Set<string>(),
  );
  return { standing, voted };
}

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
