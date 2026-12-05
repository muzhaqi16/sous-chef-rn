/**
 * A first read is authoritative, and an entry added offline is not on it. The
 * root takes the list as the server sent it; the entry's layer, rebuilt over
 * it, keeps showing the entry until its write is answered or refused.
 */
import { makeCache } from '#apollo/cache';
import { seedQuery, type MockDataFor } from '#/test-utils/apolloMockProvider';
import { AddUsualStoreDocument } from '#features/catalog/hooks/useUsualStoreWrites.generated';
import {
  addUsualStore,
  type UsualStoreInputs,
} from '#features/catalog/offline/localWrites';
import { UsualStoresDocument } from '#entities/store/usualStores.generated';
import { PendingWrites } from '../pendingWrites';

const NOW = '2026-10-30T10:00:00.000Z';
const HOME_ID = 'home-1';

/** The household's usual stores as the server lists them. */
const usualStores = (
  storeIds: string[],
): MockDataFor<typeof UsualStoresDocument> => ({
  usualStores: storeIds.map(id => ({
    id: `usual-${id}`,
    store: { id, name: `Store ${id}` },
    chain: null,
  })),
});

function setup() {
  const cache = makeCache();
  seedQuery(cache, {
    query: UsualStoresDocument,
    variables: { homeId: HOME_ID },
    data: usualStores(['store-1']),
  });
  const table = { AddUsualStore: addUsualStore };
  return { cache, writes: new PendingWrites(cache, table) };
}

type Setup = ReturnType<typeof setup>;

const listed = ({ cache }: Setup, optimistic = true) =>
  cache
    .readQuery({
      query: UsualStoresDocument,
      variables: { homeId: HOME_ID },
      optimistic,
    })
    ?.usualStores.map(entry => entry.store?.id);

const add = ({ writes }: Setup) => {
  const inputs: UsualStoreInputs = {
    homeId: HOME_ID,
    choice: { store: { id: 'store-offline', name: 'Corner shop' } },
    now: NOW,
  };
  return writes.begin(
    AddUsualStoreDocument,
    { input: { homeId: HOME_ID, target: { storeId: 'store-offline' } } },
    inputs,
  );
};

const serverRereads = ({ cache }: Setup) =>
  seedQuery(cache, {
    query: UsualStoresDocument,
    variables: { homeId: HOME_ID },
    data: usualStores(['store-1']),
  });

describe('a create the server has not taken, and a first read', () => {
  it('keeps a usual store in the list, leaving the list as the server sent it', () => {
    const screen = setup();
    add(screen);

    serverRereads(screen);
    screen.writes.rebuild();

    expect(listed(screen)).toEqual(['store-1', 'store-offline']);
    expect(listed(screen, false)).toEqual(['store-1']);
  });

  it('shows the list alone once the write is refused', () => {
    const screen = setup();
    const write = add(screen);

    serverRereads(screen);
    screen.writes.drop(write.id);

    expect(listed(screen)).toEqual(['store-1']);
  });
});
