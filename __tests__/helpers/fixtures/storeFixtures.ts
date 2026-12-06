import {
  SyncScopeKind,
  UsualStoreSource,
} from '#graphql/generated/schemaTypes';
import { eq } from 'drizzle-orm';
import {
  STORE_TABLE,
  USUAL_STORE_TABLE,
  usualStoreRows,
  type StoreRow,
  type UsualStoreRow,
} from '#entities/store/storeRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import { useStore } from '#store';
import { holdScopes, landListRows } from '../listRowSeed';

/** The person whose own stores a test reads: `user-1`, signed in. */
export function signInStoreOwner(id = 'user-1'): void {
  useStore.setState({
    user: {
      id,
      email: 'sam@example.com',
      emailVerified: true,
      onBoarded: true,
    },
  });
}

/** A household's label as its feed lands it: no address, number or chain, unless stated. */
export const storeRow = (overrides: Partial<StoreRow> = {}): StoreRow => ({
  id: 'store-1',
  name: 'Corner Grocer',
  address: null,
  storeNumber: null,
  chain: null,
  ownerHomeId: 'home-1',
  ownerUserId: null,
  ...overrides,
});

/** A store as a usual store carries it. */
export const namedStore = (
  id: string,
  name: string,
  more: Partial<NonNullable<UsualStoreRow['store']>> = {},
): NonNullable<UsualStoreRow['store']> => ({
  __typename: 'Store',
  id,
  name,
  address: null,
  storeNumber: null,
  chain: null,
  ...more,
});

/**
 * A household's usual store as its feed lands it: picked, unpinned, never
 * used, naming `store`, under the id the API computes, unless stated.
 */
export const usualStoreRow = (
  store: NonNullable<UsualStoreRow['store']> | null,
  overrides: Partial<UsualStoreRow> = {},
): UsualStoreRow => {
  const ownerHomeId =
    'ownerHomeId' in overrides ? overrides.ownerHomeId ?? null : 'home-1';
  const ownerUserId = overrides.ownerUserId ?? null;
  const target = store?.id ?? overrides.chain?.id ?? '';
  return {
    id: ownerHomeId
      ? `${ownerHomeId}:${target}`
      : `user:${ownerUserId ?? ''}:${target}`,
    addedVia: UsualStoreSource.Picked,
    pinned: false,
    lastUsedAt: null,
    store,
    chain: store?.chain ?? null,
    ...overrides,
    ownerHomeId,
    ownerUserId,
  };
};

/**
 * The person's households and their own account are read in full, so what
 * the replica holds of their stores is the whole of it.
 */
export function holdStoreScopes({
  homes = ['home-1'],
  userId = 'user-1',
}: { homes?: readonly string[]; userId?: string } = {}): void {
  holdScopes(SyncScopeKind.Home, homes);
  holdScopes(SyncScopeKind.User, [userId]);
}

/** Stores and usual stores land in the replica the suite opened. */
export function landStores({
  stores = [],
  usualStores = [],
}: {
  stores?: readonly StoreRow[];
  usualStores?: readonly UsualStoreRow[];
}): void {
  landListRows([
    ...stores.map(row => ({ table: STORE_TABLE.name, row: { ...row } })),
    ...usualStores.map(row => ({
      table: USUAL_STORE_TABLE.name,
      row: { ...row },
    })),
  ]);
}

/** The usual stores the device holds for a household. */
export function heldUsualStoreRows(ownerHomeId = 'home-1'): UsualStoreRow[] {
  const store = heldReplica();
  if (!store) return [];
  return rowDb(store)
    .select()
    .from(usualStoreRows)
    .where(eq(usualStoreRows.ownerHomeId, ownerHomeId))
    .all();
}

/** The names of the usual stores the device holds for a household, sorted. */
export const heldUsualStoreNames = (ownerHomeId = 'home-1'): string[] =>
  heldUsualStoreRows(ownerHomeId)
    .map(row => row.store?.name ?? row.chain?.name ?? '')
    .sort();
