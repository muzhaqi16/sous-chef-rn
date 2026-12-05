import { and, eq, inArray, isNull, type SQL } from 'drizzle-orm';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import type { StoreChoice } from '#domain/stores';
import { HOME_TABLE, homeRows } from '#entities/home/homeRows.generated';
import { ACCOUNT_TABLE } from '#entities/user/accountRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { holdsScope, reachOf, REACH_TABLE } from '#replica/localReplica';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';
import {
  STORE_TABLE,
  USUAL_STORE_TABLE,
  storeRows,
  usualStoreRows,
  type StoreRow,
  type UsualStoreRow,
} from './storeRows.generated';

// A position's kind is the feed's string.
const HOME_KIND: string = SyncScopeKind.Home;

/** Whose a store or usual store is: a household's, else the person's own. */
export interface StoreOwner {
  ownerHomeId: string | null;
  ownerUserId: string | null;
}

/** A store as a usual store carries it, and as a held row reads. */
export type HeldStore = NonNullable<UsualStoreRow['store']>;

/** The person's households: those the server says they reach, else those held. */
const homesOf = (store: RowStore): string[] => {
  const reached = reachOf(store, HOME_KIND);
  return reached
    ? [...reached]
    : rowDb(store)
        .select({ id: homeRows.id })
        .from(homeRows)
        .all()
        .map(({ id }) => id);
};

/**
 * The owner the API reads a store write's `homeId` as: that household; with
 * none, the person's only household, else the person.
 */
export function storeOwnerOf(
  store: RowStore | null,
  homeId: string | null,
  userId: string | null,
): StoreOwner | null {
  if (homeId) return { ownerHomeId: homeId, ownerUserId: null };
  const [only, ...others] = store ? homesOf(store) : [];
  if (only && others.length === 0) {
    return { ownerHomeId: only, ownerUserId: null };
  }
  return userId ? { ownerHomeId: null, ownerUserId: userId } : null;
}

/** `storeOwnerOf`, read again as the person's households change. */
export const useStoreOwner = (
  homeId: string | null,
  userId: string | null,
): StoreOwner | null =>
  useTableRead(
    heldReplica(),
    [HOME_TABLE.name, REACH_TABLE],
    `store-owner:${homeId ?? ''}:${userId ?? ''}`,
    open => storeOwnerOf(open, homeId, userId),
    storeOwnerOf(null, homeId, userId),
  );

/** A usual store's id, as the API computes it from its owner and target. */
export const usualStoreIdOf = (
  owner: StoreOwner,
  choice: StoreChoice,
): string => {
  const target = choice.store ? choice.store.id : choice.chain.id;
  return owner.ownerHomeId
    ? `${owner.ownerHomeId}:${target}`
    : `user:${owner.ownerUserId ?? ''}:${target}`;
};

/** The usual stores `owner` holds, as a query's condition. */
export const usualStoresOf = (owner: StoreOwner): SQL | undefined =>
  owner.ownerHomeId
    ? eq(usualStoreRows.ownerHomeId, owner.ownerHomeId)
    : and(
        isNull(usualStoreRows.ownerHomeId),
        eq(usualStoreRows.ownerUserId, owner.ownerUserId ?? ''),
      );

const asHeld = (row: StoreRow): HeldStore => ({
  __typename: 'Store',
  id: row.id,
  name: row.name,
  address: row.address,
  storeNumber: row.storeNumber,
  chain: row.chain,
});

const readStoresById = (
  store: RowStore,
  ids: readonly string[],
): Map<string, StoreRow> =>
  new Map(
    (ids.length > 0
      ? rowDb(store)
          .select()
          .from(storeRows)
          .where(inArray(storeRows.id, [...ids]))
          .all()
      : []
    ).map(row => [row.id, row]),
  );

/** Each usual store naming its store's held row where one is held, else its copy. */
const withHeldStores = (
  store: RowStore,
  rows: UsualStoreRow[],
): UsualStoreRow[] => {
  const held = readStoresById(
    store,
    rows.flatMap(row => (row.store ? [row.store.id] : [])),
  );
  return rows.map(row => {
    const named = row.store ? held.get(row.store.id) : undefined;
    return named ? { ...row, store: asHeld(named) } : row;
  });
};

const readUsualStores = (
  store: RowStore,
  owner: StoreOwner,
): UsualStoreRow[] | null => {
  const scope = owner.ownerHomeId ?? owner.ownerUserId;
  if (!scope || !holdsScope(store, scope)) return null;
  return withHeldStores(
    store,
    rowDb(store)
      .select()
      .from(usualStoreRows)
      .where(usualStoresOf(owner))
      .all(),
  );
};

// A scope's full read always writes its root, the home or the account, so a
// scope that holds no usual store still reads as held once it lands.
const USUAL_STORE_READS = [
  USUAL_STORE_TABLE.name,
  STORE_TABLE.name,
  HOME_TABLE.name,
  ACCOUNT_TABLE.name,
];

/**
 * An owner's usual stores, each naming its store's held row over its copy, so
 * a rename shows at once; null until the owner's scope is held.
 */
export const useHeldUsualStores = (
  owner: StoreOwner | null,
): UsualStoreRow[] | null =>
  useTableRead(
    owner ? heldReplica() : null,
    USUAL_STORE_READS,
    `usual-stores:${owner?.ownerHomeId ?? ''}:${owner?.ownerUserId ?? ''}`,
    open => (owner ? readUsualStores(open, owner) : null),
    null,
  );

/**
 * Every store the device holds: the ones owned, and those usual stores name,
 * each once, its held row over a copy.
 */
const readHeldStores = (store: RowStore): HeldStore[] => {
  const byId = new Map<string, HeldStore>();
  for (const { store: named } of rowDb(store)
    .select({ store: usualStoreRows.store })
    .from(usualStoreRows)
    .all()) {
    if (named) byId.set(named.id, named);
  }
  for (const row of rowDb(store).select().from(storeRows).all()) {
    byId.set(row.id, asHeld(row));
  }
  return [...byId.values()];
};

const NO_STORES: HeldStore[] = [];

/** Every store the device holds, for a search offline. */
export const useAllHeldStores = (): HeldStore[] =>
  useTableRead(
    heldReplica(),
    [STORE_TABLE.name, USUAL_STORE_TABLE.name],
    'held-stores',
    readHeldStores,
    NO_STORES,
  );

/** A store the device holds: its row, else a usual store's copy of it. */
export const readHeldStore = (
  store: RowStore,
  id: string,
): HeldStore | null => {
  const row = rowDb(store)
    .select()
    .from(storeRows)
    .where(eq(storeRows.id, id))
    .get();
  if (row) return asHeld(row);
  return readHeldStores(store).find(held => held.id === id) ?? null;
};

/** `readHeldStore`, read again as either table changes. */
export const useHeldStore = (id: string | null): HeldStore | null =>
  useTableRead(
    id ? heldReplica() : null,
    [STORE_TABLE.name, USUAL_STORE_TABLE.name],
    `held-store:${id ?? ''}`,
    open => (id ? readHeldStore(open, id) : null),
    null,
  );

/** A store the device holds now, outside React. */
export const heldStore = (id: string): HeldStore | null => {
  const store = heldReplica();
  return store ? readHeldStore(store, id) : null;
};
