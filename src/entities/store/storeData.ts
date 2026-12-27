import { eq, isNotNull } from 'drizzle-orm';
import {
  SHOPPING_LIST_TABLE,
  shoppingListRows,
} from '#entities/shoppingList/listRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { mapRows, type MappedRows } from '#replica/mapRows';
import { rowDb } from '#replica/rowDb';
import { REACH_TABLE, type RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';
import { useUser } from '#store/useAppStore';
import {
  type ChainIndex,
  chainIndexIn,
} from '#entities/storeChain/storeChainData';
import { heldEntry } from '#utils/heldEntry';
import { STORE_CHAIN_TABLE } from '#entities/storeChain/storeChainRows.generated';
import {
  comparedSince,
  lastUsedStoreOf,
  type Store,
  type UsualStore,
} from './domain/store';
import {
  readHeldStores,
  readUsualStores,
  storeOwnerOf,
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

const toStore = (
  { id, name, address, storeNumber, chain }: HeldStore,
  chains: ChainIndex,
): Store => ({
  id,
  name,
  address,
  storeNumber,
  chain: heldEntry(chains, chain),
});

const toUsualStore = (row: UsualStoreRow, chains: ChainIndex): UsualStore => ({
  id: row.id,
  store: row.store && toStore(row.store, chains),
  chain: heldEntry(chains, row.chain),
  isPinned: row.isPinned,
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
    [...USUAL_STORE_READS, STORE_CHAIN_TABLE.name],
    `usual-store-values:${owner?.ownerHomeId ?? ''}:${
      owner?.ownerUserId ?? ''
    }`,
    (open, previous) => {
      const rows = owner ? readUsualStores(open, owner) : null;
      const chains = chainIndexIn(open);
      return (
        rows &&
        mapRows(
          rows,
          previous ?? undefined,
          row => toUsualStore(row, chains),
          chains,
        )
      );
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
    [STORE_TABLE.name, USUAL_STORE_TABLE.name, STORE_CHAIN_TABLE.name],
    'held-store-values',
    open => {
      const chains = chainIndexIn(open);
      return readHeldStores(open).map(store => toStore(store, chains));
    },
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

const readLastUsedStore = (
  open: RowStore,
  homeId: string | null,
  userId: string | null,
): Store | null => {
  const owner = storeOwnerOf(open, homeId, userId);
  const usual = owner && readUsualStores(open, owner);
  if (!usual) return null;
  const chains = chainIndexIn(open);
  return lastUsedStoreOf(
    usual.map(row => toUsualStore(row, chains)),
    comparedSince(Date.now()),
    listedOf(open, owner),
  );
};

/**
 * The store used last, of the usual ones a list of `homeId`'s, or one in no
 * home, is compared with; null while none is held.
 */
export function useLastUsedStore(homeId: string | null): Store | null {
  const userId = useUser()?.id ?? null;
  return useTableRead(
    heldReplica(),
    [
      ...USUAL_STORE_READS,
      STORE_CHAIN_TABLE.name,
      SHOPPING_LIST_TABLE.name,
      REACH_TABLE,
    ],
    `last-used-store:${homeId ?? ''}:${userId ?? ''}`,
    open => readLastUsedStore(open, homeId, userId),
    null,
  );
}

/** `useLastUsedStore` as it is now, outside React. */
export const heldLastUsedStore = (
  homeId: string | null,
  userId: string | null,
): Store | null => {
  const store = heldReplica();
  return store && readLastUsedStore(store, homeId, userId);
};
