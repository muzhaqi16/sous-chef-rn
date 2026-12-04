import { eq, isNotNull } from 'drizzle-orm';
import {
  SHOPPING_LIST_TABLE,
  shoppingListRows,
} from '#entities/shoppingList/listRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';
import { useUser } from '#store/useAppStore';

const NONE: ReadonlySet<string> = new Set();

/** A home's lists' stores, or the stores of the lists `owner` owns. */
const idsOf = (store: RowStore, homeId: string | null, owner: string) =>
  new Set(
    rowDb(store)
      .select({
        targetStore: shoppingListRows.targetStore,
        ownerships: shoppingListRows.ownerships,
      })
      .from(shoppingListRows)
      .where(
        homeId
          ? eq(shoppingListRows.homeId, homeId)
          : isNotNull(shoppingListRows.targetStore),
      )
      .all()
      .flatMap(({ targetStore, ownerships }) =>
        targetStore &&
        (homeId || ownerships.some(({ user }) => user.id === owner))
          ? [targetStore.id]
          : [],
      ),
  );

/**
 * The stores the lists of a usual store's owner target: every list of a
 * household (`homeId`), or the lists the person owns (`null`). A deleted list
 * is not held, and a template or completed list counts, as the API counts it.
 */
export function useListedStoreIds(homeId: string | null): ReadonlySet<string> {
  const user = useUser();
  const owner = homeId ?? user?.id ?? null;
  return useTableRead(
    owner ? heldReplica() : null,
    SHOPPING_LIST_TABLE.name,
    `listed:${homeId ? 'home' : 'own'}:${owner ?? ''}`,
    store => (owner ? idsOf(store, homeId, owner) : NONE),
    NONE,
  );
}
