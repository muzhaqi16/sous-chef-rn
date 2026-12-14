import { UsualStoreSource } from '#graphql/generated/schemaTypes';
import {
  STORE_TABLE,
  USUAL_STORE_TABLE,
  type StoreRow,
  type UsualStoreRow,
} from '#entities/store/storeRows.generated';
import { landListRows } from '../listRowSeed';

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
    isPinned: false,
    lastUsedAt: null,
    store,
    chain: store?.chain ?? null,
    ...overrides,
    ownerHomeId,
    ownerUserId,
  };
};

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
