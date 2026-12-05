import { ListSyncHarness } from '#/test-utils/listSyncHarness';
import {
  AddUsualStoreDocument,
  RemoveUsualStoreDocument,
} from '#features/catalog/hooks/useUsualStoreWrites.generated';

/**
 * `sync/offline-writes`: a row removed and made again under the id it had is
 * held once the server takes both, whether they are sent as they are made or
 * replayed after a restart. A usual store's id is computed from its owner and
 * store, so adding one back makes the id its removal took away.
 */

jest.mock('#apollo/links/index', () => ({
  createLink: () =>
    jest
      .requireActual<typeof import('#/test-utils/listSyncHarness')>(
        '#/test-utils/listSyncHarness',
      )
      .harnessLink(),
}));

const CORNER_GROCER = { store: { id: 'store-1', name: 'Corner Grocer' } };
const HELD = ['user:user-1:store-1'];

let harness: ListSyncHarness;

beforeEach(async () => {
  harness = new ListSyncHarness({ account: true });
  harness.server.holdsUsualStore('store-1', 'Corner Grocer');
  await harness.boot();
  await harness.until(
    view => view.stores.includes('Corner Grocer'),
    'the usual store',
  );
});

afterEach(async () => {
  await harness.stop();
  jest.restoreAllMocks();
});

describe('A usual store removed and added again is held', () => {
  it('as the two are sent', async () => {
    await harness.act(view => view.removeStore(CORNER_GROCER));
    await harness.until(
      view => view.stores.length === 0,
      'the usual store taken away',
    );

    await harness.act(view => view.addStore(CORNER_GROCER));

    expect(harness.view.stores).toEqual(['Corner Grocer']);
    expect(harness.view.pendingCount).toBe(0);
    await harness.receive();
    expect(harness.view.stores).toEqual(['Corner Grocer']);
    expect(harness.server.usualStoreIds()).toEqual(HELD);
  });

  it('when both are replayed after a restart', async () => {
    harness.offline();
    await harness.act(view => view.removeStore(CORNER_GROCER));
    await harness.act(view => view.addStore(CORNER_GROCER));

    await harness.restart();
    await harness.until(
      view => view.stores.includes('Corner Grocer'),
      'the usual store after the restart',
    );
    await harness.online();

    expect(harness.server.received(RemoveUsualStoreDocument)).toBe(1);
    expect(harness.server.received(AddUsualStoreDocument)).toBe(1);
    expect(harness.view.stores).toEqual(['Corner Grocer']);
    expect(harness.view.pendingCount).toBe(0);
    await harness.receive();
    expect(harness.view.stores).toEqual(['Corner Grocer']);
    expect(harness.server.usualStoreIds()).toEqual(HELD);
  });

  // A replay sends the add as soon as the removal is answered, on a fast
  // device in the same millisecond.
  it('when the add is sent in the millisecond the removal is answered', async () => {
    harness.offline();
    await harness.act(view => view.removeStore(CORNER_GROCER));
    await harness.act(view => view.addStore(CORNER_GROCER));
    jest.spyOn(Date, 'now').mockReturnValue(Date.now());

    await harness.online();

    expect(harness.view.stores).toEqual(['Corner Grocer']);
    expect(harness.server.usualStoreIds()).toEqual(HELD);
  });
});
