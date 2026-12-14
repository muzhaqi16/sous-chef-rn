/**
 * Stores and the usual stores an owner keeps, in the app's terms. A test
 * states only what it turns on: a store is `home-1`'s label, with no address,
 * number or chain; a usual store is `home-1`'s, picked, unpinned and never
 * used. The owner's scope is held by `aHome` (a household's) or `anAccount`
 * (the person's own), as the feed holds it once read in full.
 */
import type {
  StoreChain,
  UsualStoreSource,
} from '#entities/store/domain/store';
import type { UsualStore_RowFragment } from '#entities/store/store.generated';
import {
  STORE_TABLE,
  USUAL_STORE_TABLE,
} from '#entities/store/storeRows.generated';
import { landListRows } from '../listRowSeed';
import type { Seed } from './seed';

export interface StoreSeed {
  id: string;
  name?: string;
  address?: string | null;
  storeNumber?: string | null;
  chain?: StoreChain | null;
}

/** Whose a store or usual store is: `home`'s, or with `home` null, `user`'s. */
interface OwnerSeed {
  /** `home-1` unless stated; null for the person's own. */
  home?: string | null;
  /** The person whose own it is; `user-1` unless stated. */
  user?: string;
}

export type OwnedStoreSeed = StoreSeed & OwnerSeed;

export interface UsualStoreSeed extends OwnerSeed {
  /** The store it names. */
  store?: StoreSeed;
  /** The chain it names as any of its stores, when it names no store. */
  chain?: StoreChain;
  isPinned?: boolean;
  addedVia?: UsualStoreSource;
  lastUsedAt?: string | null;
}

type NamedStore = NonNullable<UsualStore_RowFragment['store']>;

const chainRow = (chain: StoreChain | null | undefined): NamedStore['chain'] =>
  chain ? { __typename: 'StoreChain', ...chain } : null;

const storeOf = ({
  id,
  name = 'Corner Grocer',
  address = null,
  storeNumber = null,
  chain = null,
}: StoreSeed): NamedStore => ({
  __typename: 'Store',
  id,
  name,
  address,
  storeNumber,
  chain: chainRow(chain),
});

const ownerOf = ({ home = 'home-1', user = 'user-1' }: OwnerSeed) => ({
  ownerHomeId: home,
  ownerUserId: home ? null : user,
});

/**
 * A usual store as the API states it, under the id it computes from its
 * owner and target; an answer's list is these.
 */
export const usualStoreAnswer = ({
  store,
  chain,
  isPinned = false,
  addedVia = 'PICKED',
  lastUsedAt = null,
  ...owner
}: UsualStoreSeed): UsualStore_RowFragment => {
  const { ownerHomeId, ownerUserId } = ownerOf(owner);
  const named = store ? storeOf(store) : null;
  const target = store?.id ?? chain?.id ?? '';
  return {
    __typename: 'UsualStore',
    id: ownerHomeId
      ? `${ownerHomeId}:${target}`
      : `user:${ownerUserId ?? ''}:${target}`,
    addedVia,
    isPinned,
    lastUsedAt,
    ownerHomeId,
    ownerUserId,
    store: named,
    chain: named?.chain ?? chainRow(chain),
  };
};

/** A store its owner's feed holds: a label, unless it states where it is. */
export const aStore = (seed: OwnedStoreSeed): Seed => ({
  land() {
    const { __typename, ...store } = storeOf(seed);
    landListRows([
      { table: STORE_TABLE.name, row: { ...store, ...ownerOf(seed) } },
    ]);
  },
});

/**
 * A usual store its owner's feed holds. Landed again, it is the server's newer
 * copy, as another member's change reaches this device.
 */
export const aUsualStore = (seed: UsualStoreSeed): Seed => ({
  land() {
    const { __typename, ...row } = usualStoreAnswer(seed);
    landListRows([{ table: USUAL_STORE_TABLE.name, row }]);
  },
});
