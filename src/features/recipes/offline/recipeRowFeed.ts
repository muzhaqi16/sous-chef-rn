import { feedOnReplicaOnly, type RowFeedSpec } from '#apollo/feed/rowFeed';
import { fillsLater } from '#entities/recipe/heldRecipes';
import { heldUnder } from '#replica/heldRows';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import type { RowStore } from '#replica/rowStore';
import type { RowKey } from '#replica/rowWrites';
import {
  RECIPE_INGREDIENT_TABLE,
  RECIPE_REVIEW_TABLE,
  RECIPE_ROW_TABLES,
  RECIPE_TABLE,
} from '#entities/recipe/recipeRows.generated';
import {
  RecipeFeedChangesDocument,
  RecipeFeedSnapshotDocument,
} from './recipeFeed.generated';

/** A recipe's row, its lines' and its reviews', the copies a pending write shadows included. */
export const rowsOfRecipe = (store: RowStore, id: string): RowKey[] => [
  { table: RECIPE_TABLE.name, id },
  ...heldUnder(store, RECIPE_INGREDIENT_TABLE.name, 'recipeId', [id]),
  ...heldUnder(store, RECIPE_REVIEW_TABLE.name, 'recipeId', [id]),
];

/** The recipes over the replica: a recipe, its lines and its reviews. */
const RECIPE_ROWS: RowFeedSpec = {
  kind: SyncScopeKind.Recipe,
  tables: RECIPE_ROW_TABLES,
  changes: RecipeFeedChangesDocument,
  snapshot: RecipeFeedSnapshotDocument,
  rowsOf: rowsOfRecipe,
  // No screen keeps a recipe selected.
  isOnScreen: () => false,
  fillsLater,
};

/** The recipe feed, which only the replica holds. */
export const recipeFeedOnStore = feedOnReplicaOnly(RECIPE_ROWS);
