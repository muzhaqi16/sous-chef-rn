import { ApolloLink } from '@apollo/client';
import { createQueueLink } from '#apollo/offlineQueue/queueLink';
import { queueStore } from '#apollo/offlineQueue/queueStore';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aUsualStore } from '#/test-utils/builders/store';
import {
  makeQueuedMutation,
  queuedMutationFor,
} from '#/test-utils/queuedMutation';
import { settledInAct } from '#/test-utils/settledInAct';
import type { StoreChoice } from '#domain/stores';
import { alertService } from '#services/alertService';
import { useStore } from '#store';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { useUsualStores } from '#features/catalog/hooks/useUsualStores';
import { useUsualStoreWrites } from '#features/catalog/hooks/useUsualStoreWrites';
import { AddUsualStoreDocument } from '#features/catalog/hooks/useUsualStoreWrites.generated';
import { CreateReceiptCheckInDocument } from '#features/receipts/hooks/useReceiptCheckIn.generated';

jest.mock('#apollo/offlineQueue/queueManager', () => ({
  queueManager: {
    requestDrain: jest.fn(),
    drainAfterPass: jest.fn(),
    withdrawUnqueueableWrite: jest.fn(),
    isDrainHeld: jest.fn(() => false),
  },
}));

const USER_ID = 'user-1';

const marketDistrict: StoreChoice = {
  store: { id: 's2', name: 'Giant Eagle Market District' },
};

/** The household's usual stores and their writes, sent through the queue. */
const renderWrites = (server: EdgeServer) =>
  renderHookOnDevice(
    () => ({
      read: useUsualStores('home-1'),
      writes: useUsualStoreWrites('home-1'),
    }),
    {
      seed: [
        anAccount({ id: USER_ID }),
        aHome({ id: 'home-1' }),
        aUsualStore({
          store: { id: 's2', name: 'Giant Eagle Market District' },
        }),
      ],
      link: ApolloLink.from([createQueueLink(), server.link]),
    },
  ).result;

const queued = () =>
  queueStore
    .getMutationsForUser(USER_ID)
    .map(({ operationName, variables }) => [operationName, variables]);

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  queueStore.clearQueueForUser(USER_ID);
  useStore.setState({ isOnline: true, apiReachable: null });
});

describe('the usual-store writes offline', () => {
  beforeEach(() => {
    useStore.setState({ isOnline: false, apiReachable: null });
  });

  // Replayed in this order, the server ends with the store unpinned.
  it('queue a pin and an unpin in order, and keep the rows as tapped', async () => {
    const result = renderWrites(new EdgeServer());

    await settledInAct(async () => {
      await result.current.writes.setPinned(marketDistrict, true);
      await result.current.writes.setPinned(marketDistrict, false);
    });

    const target = { storeId: 's2' };
    expect(queued()).toEqual([
      [
        'UpdateUsualStore',
        { input: { homeId: 'home-1', target, isPinned: true } },
      ],
      [
        'UpdateUsualStore',
        { input: { homeId: 'home-1', target, isPinned: false } },
      ],
    ]);
    expect(result.current.read.stores?.[0]).toMatchObject({
      key: 'store:s2',
      isPinned: false,
    });
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('show a picked store at once, kept while it waits', async () => {
    const result = renderWrites(new EdgeServer());

    await settledInAct(() =>
      result.current.writes.add({ store: { id: 's7', name: 'Corner Grocer' } }),
    );

    expect(
      result.current.read.stores?.find(row => row.key === 'store:s7'),
    ).toMatchObject({ addedVia: 'PICKED' });
    expect(queued().map(([name]) => name)).toEqual(['AddUsualStore']);
  });
});

describe('the usual-store writes online, with an earlier write still queued', () => {
  beforeEach(() => {
    useStore.setState({ isOnline: true, apiReachable: true });
    queueStore.setCurrentUserId(USER_ID);
  });

  afterEach(() => {
    queueStore.clearCurrentUserId();
  });

  // Sent ahead of the add, the removal would find nothing and the add's
  // replay would put the store back.
  it('keep a removal behind the add the network failed', async () => {
    const server = new EdgeServer().fails(
      AddUsualStoreDocument,
      new NetworkRequestError('Network request failed'),
    );
    const result = renderWrites(server);
    const giantEagle = { store: { id: 's9', name: 'Giant Eagle' } };

    await settledInAct(async () => {
      await result.current.writes.add(giantEagle);
      await result.current.writes.remove(giantEagle);
    });

    expect(server.received.map(({ operation }) => operation)).toEqual([
      'AddUsualStore',
    ]);
    expect(queued().map(([name]) => name)).toEqual([
      'AddUsualStore',
      'RemoveUsualStore',
    ]);
  });

  // The check-in adds its store on replay, so a removal sent ahead of it
  // would be undone.
  it('keep a removal behind the check-in that adds the store', async () => {
    const server = new EdgeServer();
    const result = renderWrites(server);
    queueStore.addMutation(
      makeQueuedMutation({
        ...queuedMutationFor(CreateReceiptCheckInDocument),
        userId: USER_ID,
        orderedBy: 's3',
      }),
    );

    await settledInAct(() =>
      result.current.writes.remove({
        store: { id: 's3', name: 'ALDI Wilkinsburg' },
      }),
    );

    expect(server.received).toEqual([]);
    expect(queued().map(([name]) => name)).toEqual([
      'CreateReceiptCheckIn',
      'RemoveUsualStore',
    ]);
  });
});
