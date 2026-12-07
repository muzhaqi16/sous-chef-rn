import { eq, isNotNull } from 'drizzle-orm';
import {
  SHOPPING_LIST_TABLE,
  shoppingListRows,
} from '#entities/shoppingList/listRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { mapRows, type MappedRows } from '#replica/mapRows';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';
import { useUser } from '#store/useAppStore';
import type { Store, UsualStore } from './domain/store';
import {
  readHeldStores,
  readUsualStores,
  useStoreOwner as useOwnerOf,
  USUAL_STORE_READS,
  type HeldStore,
  type StoreOwner,
} from './heldStores';
import {
  STORE_TABLE,
  USUAL_STORE_TABLE,
  type UsualStoreRow,
} from './storeRows.generated';

const toStore = ({
  id,
  name,
  address,
  storeNumber,
  chain,
}: HeldStore): Store => ({
  id,
  name,
  address,
  storeNumber,
  chain: chain && { id: chain.id, name: chain.name },
});

const toUsualStore = (row: UsualStoreRow): UsualStore => ({
  id: row.id,
  store: row.store && toStore(row.store),
  chain: row.chain && { id: row.chain.id, name: row.chain.name },
  pinned: row.pinned,
  addedVia: row.addedVia,
  lastUsedAt: row.lastUsedAt,
});

/**
 * Whose a store write for `homeId` is, as the API reads it: that household;
 * with none, the person's only household, else the person.
 */
export const useStoreOwner = (homeId: string | null): StoreOwner | null =>
  useOwnerOf(homeId, useUser()?.id ?? null);

/**
 * An owner's usual stores, each naming its store as the device holds it, so a
 * rename shows at once; null until the owner's scope is held.
 */
export function useHeldUsualStores(
  owner: StoreOwner | null,
): readonly UsualStore[] | null {
  const read = useTableRead<MappedRows<UsualStore> | null>(
    owner ? heldReplica() : null,
    USUAL_STORE_READS,
    `usual-store-values:${owner?.ownerHomeId ?? ''}:${
      owner?.ownerUserId ?? ''
    }`,
    (open, previous) => {
      const rows = owner ? readUsualStores(open, owner) : null;
      return rows && mapRows(rows, previous ?? undefined, toUsualStore);
    },
    null,
  );
  return read?.values ?? null;
}

const NO_STORES: Store[] = [];

/** Every store the device holds, for a search offline. */
export const useAllHeldStores = (): Store[] =>
  useTableRead(
    heldReplica(),
    [STORE_TABLE.name, USUAL_STORE_TABLE.name],
    'held-store-values',
    open => readHeldStores(open).map(toStore),
    NO_STORES,
  );

const NONE: ReadonlySet<string> = new Set();

/** The stores a household's lists are for, or those of the lists `userId` owns. */
const listedOf = (store: RowStore, { ownerHomeId, ownerUserId }: StoreOwner) =>
  new Set(
    rowDb(store)
      .select({
        targetStore: shoppingListRows.targetStore,
        ownerships: shoppingListRows.ownerships,
      })
      .from(shoppingListRows)
      .where(
        ownerHomeId
          ? eq(shoppingListRows.homeId, ownerHomeId)
          : isNotNull(shoppingListRows.targetStore),
      )
      .all()
      .flatMap(({ targetStore, ownerships }) =>
        targetStore &&
        (ownerHomeId || ownerships.some(({ user }) => user.id === ownerUserId))
          ? [targetStore.id]
          : [],
      ),
  );

/**
 * The stores an owner's lists are for: every list of a household, or the
 * lists the person owns. A deleted list is not held, and a template or
 * completed list counts, as the API counts it.
 */
export const useListedStoreIds = (
  owner: StoreOwner | null,
): ReadonlySet<string> =>
  useTableRead(
    owner ? heldReplica() : null,
    SHOPPING_LIST_TABLE.name,
    `listed:${owner?.ownerHomeId ?? `own:${owner?.ownerUserId ?? ''}`}`,
    open => (owner ? listedOf(open, owner) : NONE),
    NONE,
  );
