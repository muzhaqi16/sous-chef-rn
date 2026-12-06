import { eq } from 'drizzle-orm';
import {
  DISMISSED_SUGGESTION_TABLE,
  dismissedSuggestionRows,
} from '#entities/dismissedSuggestion/dismissalRows.generated';
import {
  PANTRY_ITEM_TABLE,
  pantryItemRows,
} from '#entities/pantryItem/pantryRows.generated';
import {
  SHOPPING_LIST_ITEM_TABLE,
  shoppingListItemRows,
} from '#entities/shoppingList/listRows.generated';
import { SuggestionSurface } from '#graphql/generated/schemaTypes';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';

const NONE: ReadonlySet<string> = new Set();

/** The items the target list or pantry holds. */
function heldIn(
  store: RowStore,
  surface: SuggestionSurface,
  targetId: string,
): string[] {
  const db = rowDb(store);
  switch (surface) {
    case SuggestionSurface.Pantry:
      return db
        .select({ itemId: pantryItemRows.itemId })
        .from(pantryItemRows)
        .where(eq(pantryItemRows.pantryId, targetId))
        .all()
        .map(({ itemId }) => itemId);
    case SuggestionSurface.Shopping:
      return db
        .select({ item: shoppingListItemRows.item })
        .from(shoppingListItemRows)
        .where(eq(shoppingListItemRows.listId, targetId))
        .all()
        .flatMap(({ item }) => (item ? [item.id] : []));
    default:
      return [];
  }
}

const tablesOf = (surface: SuggestionSurface) => [
  DISMISSED_SUGGESTION_TABLE.name,
  surface === SuggestionSurface.Pantry
    ? PANTRY_ITEM_TABLE.name
    : SHOPPING_LIST_ITEM_TABLE.name,
];

/**
 * The items a sheet's catalog sections leave out, as the server leaves them
 * out: what the target holds, and what the person dismissed on its surface,
 * on this device or another.
 */
export function useNotSuggested(
  surface: SuggestionSurface,
  targetId: string | undefined,
): ReadonlySet<string> {
  return useTableRead(
    targetId ? heldReplica() : null,
    tablesOf(surface),
    `notSuggested:${surface}:${targetId ?? ''}`,
    store =>
      targetId
        ? new Set([
            ...heldIn(store, surface, targetId),
            ...rowDb(store)
              .select({ itemId: dismissedSuggestionRows.itemId })
              .from(dismissedSuggestionRows)
              .where(eq(dismissedSuggestionRows.surface, surface))
              .all()
              .map(({ itemId }) => itemId),
          ])
        : NONE,
    NONE,
  );
}
