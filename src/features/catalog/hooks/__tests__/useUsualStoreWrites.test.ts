import { createElement, type ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react-native';
import { ApolloClient, ApolloLink, Observable } from '@apollo/client';
import { ApolloProvider } from '@apollo/client/react';
import { MockLink } from '@apollo/client/testing';
import { makeCache } from '#apollo/cache';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import { createQueueLink } from '#apollo/offlineQueue/queueLink';
import { queueStore } from '#apollo/offlineQueue/queueStore';
import { useStore } from '#store';
import { alertService } from '#services/alertService';
import {
  inputOf,
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import {
  attachReplicaForSeeds,
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import {
  holdStoreScopes,
  landStores,
  namedStore,
  signInStoreOwner,
  storeRow,
  usualStoreRow,
} from '#/test-utils/fixtures/storeFixtures';
import type { UsualStore_RowFragment } from '#entities/store/store.generated';
import { operationLog } from '#/test-utils/operationLog';
import { settledInAct } from '#/test-utils/settledInAct';
import {
  makeQueuedMutation,
  queuedMutationFor,
} from '#/test-utils/queuedMutation';
import { ErrorCode, UsualStoreSource } from '#graphql/generated/schemaTypes';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { storeChoiceName } from '#domain/stores';
import { t } from '#i18n';
import {
  useUsualStores,
  type UsualStoreRow,
} from '#features/catalog/hooks/useUsualStores';
import { useUsualStoreWrites } from '#features/catalog/hooks/useUsualStoreWrites';
import {
  AddUsualStoreDocument,
  RemoveUsualStoreDocument,
  UpdateUsualStoreDocument,
} from '#features/catalog/hooks/useUsualStoreWrites.generated';
import { CreateReceiptCheckInDocument } from '#features/receipts/hooks/useReceiptCheckIn.generated';

jest.mock('#apollo/offlineQueue/queueManager', () => ({
  queueManager: {
    requestDrain: jest.fn(),
    drainAfterPass: jest.fn(),
    withdrawUnqueueableWrite: jest.fn(),
    isDrainHeld: jest.fn(() => false),
  },
}));

const entry = (
  storeId: string,
  name: string,
  over: Parameters<typeof usualStoreRow>[1] = {},
) =>
  usualStoreRow(namedStore(storeId, name), {
    addedVia: UsualStoreSource.Receipt,
    lastUsedAt: '2026-10-20T12:00:00.000Z',
    ...over,
  });

const banksville = entry('s1', 'Giant Eagle Banksville');
const marketDistrict = entry('s2', 'Giant Eagle Market District', {
  lastUsedAt: '2026-10-10T12:00:00.000Z',
});

/** The household's two usual stores, its scope read in full. */
const seeded = () => {
  landStores({ usualStores: [banksville, marketDistrict] });
  holdStoreScopes();
};

const useBoth = () => ({
  read: useUsualStores('home-1'),
  writes: useUsualStoreWrites('home-1'),
});

/** An answer's list, as the API states it: every row whole. */
const listed = (...rows: ReturnType<typeof entry>[]) =>
  rows.map(
    (row): UsualStore_RowFragment => ({
      __typename: 'UsualStore',
      ...row,
    }),
  );

const names = (rows: UsualStoreRow[] | null) =>
  rows?.map(row => storeChoiceName(row.choice, t));

const rowFor = (rows: UsualStoreRow[] | null, key: string) =>
  rows?.find(row => row.key === key);

beforeEach(() => {
  jest.clearAllMocks();
  openReplicaForSeeds();
  signInStoreOwner();
  seeded();
});

afterEach(dropReplicaForSeeds);

describe('useUsualStoreWrites', () => {
  it("pins at once, sends the pin for its owner, and lands the answer's list", async () => {
    const pin = recordMock(UpdateUsualStoreDocument, {
      data: {
        updateUsualStore: {
          __typename: 'UpdateUsualStorePayload',
          usualStores: listed({ ...banksville, pinned: true }, marketDistrict),
        },
      },
    });
    const { result } = renderHookWithApollo(useBoth, {
      operationMocks: [pin.mock],
    });

    let saved: Promise<boolean> | undefined;
    act(() => {
      saved = result.current.writes.setPinned(
        { store: { id: 's1', name: 'Giant Eagle Banksville' } },
        true,
      );
    });

    expect(rowFor(result.current.read.stores, 'store:s1')).toMatchObject({
      pinned: true,
    });
    expect(await settledInAct(() => saved)).toBe(true);
    expect(pin.fired).toEqual([
      { input: { homeId: 'home-1', target: { storeId: 's1' }, pinned: true } },
    ]);
    expect(result.current.read.stores?.[0]).toMatchObject({
      key: 'store:s1',
      pinned: true,
    });
  });

  // "Could you save?" compares the list at these stores.
  it('sends a second tap only once the first has answered, so they land in order', async () => {
    const store = { store: { id: 's1', name: 'Giant Eagle Banksville' } };
    const pinned = (value: boolean) =>
      recordMock(UpdateUsualStoreDocument, {
        match: vars => inputOf(vars).pinned === value,
        held: value,
        data: {
          updateUsualStore: {
            __typename: 'UpdateUsualStorePayload',
            usualStores: listed(
              { ...banksville, pinned: value },
              marketDistrict,
            ),
          },
        },
      });
    const pin = pinned(true);
    const unpin = pinned(false);
    const log = operationLog();
    const { result } = renderHookWithApollo(useBoth, {
      links: [log.link],
      operationMocks: [pin.mock, unpin.mock],
    });

    let tapped: Promise<boolean[]> | undefined;
    act(() => {
      tapped = Promise.all([
        result.current.writes.setPinned(store, true),
        result.current.writes.setPinned(store, false),
      ]);
    });
    await log.requested(UpdateUsualStoreDocument);
    await act(async () => undefined);

    expect(pin.fired).toHaveLength(1);
    expect(unpin.fired).toHaveLength(0);

    pin.release();
    await settledInAct(() => tapped);

    expect(unpin.fired).toHaveLength(1);
    expect(rowFor(result.current.read.stores, 'store:s1')).toMatchObject({
      pinned: false,
    });
  });

  it('re-reads the list savings once a write is applied, not while it is queued', async () => {
    const refetchQueries = jest.spyOn(ApolloClient.prototype, 'refetchQueries');
    const pinned = recordMock(UpdateUsualStoreDocument, {
      data: {
        updateUsualStore: {
          __typename: 'UpdateUsualStorePayload',
          usualStores: listed({ ...banksville, pinned: true }, marketDistrict),
        },
      },
      maxUsageCount: 1,
    });
    const queued = recordMock(UpdateUsualStoreDocument, {
      data: { updateUsualStore: null },
    });
    const { result } = renderHookWithApollo(useBoth, {
      operationMocks: [pinned.mock, queued.mock],
    });
    const banks = { store: { id: 's1', name: 'Giant Eagle Banksville' } };

    await settledInAct(() => result.current.writes.setPinned(banks, true));
    expect(refetchQueries).toHaveBeenCalledTimes(1);
    expect(refetchQueries).toHaveBeenCalledWith({ include: ['ListSavings'] });

    await settledInAct(() => result.current.writes.setPinned(banks, false));
    expect(refetchQueries).toHaveBeenCalledTimes(1);
    refetchQueries.mockRestore();
  });

  it('adds a picked store at once, named as the device holds it, and the answer lands it', async () => {
    landStores({
      stores: [
        storeRow({ id: 's3', name: 'ALDI Wilkinsburg', address: '9 Penn Ave' }),
      ],
    });
    const aldi = entry('s3', 'ALDI Wilkinsburg', {
      addedVia: UsualStoreSource.Picked,
      lastUsedAt: '2026-10-29T12:00:00.000Z',
    });
    const add = recordMock(AddUsualStoreDocument, {
      data: {
        addUsualStore: {
          __typename: 'AddUsualStorePayload',
          usualStores: listed(aldi, banksville, marketDistrict),
        },
      },
    });
    const { result } = renderHookWithApollo(useBoth, {
      operationMocks: [add.mock],
    });

    let saved: Promise<boolean> | undefined;
    act(() => {
      saved = result.current.writes.add({
        store: { id: 's3', name: 'ALDI Wilkinsburg' },
      });
    });

    expect(rowFor(result.current.read.stores, 'store:s3')).toMatchObject({
      address: '9 Penn Ave',
      addedVia: UsualStoreSource.Picked,
    });
    await settledInAct(() => saved);
    expect(add.fired).toEqual([
      { input: { homeId: 'home-1', target: { storeId: 's3' } } },
    ]);
    expect(names(result.current.read.stores)).toEqual([
      'ALDI Wilkinsburg',
      'Giant Eagle Banksville',
      'Giant Eagle Market District',
    ]);
  });

  it('adds a whole chain by its id', async () => {
    const add = recordMock(AddUsualStoreDocument, {
      data: { addUsualStore: null },
    });
    const { result } = renderHookWithApollo(useBoth, {
      operationMocks: [add.mock],
    });

    await settledInAct(() =>
      result.current.writes.add({ chain: { id: 'chain-aldi', name: 'ALDI' } }),
    );

    expect(add.fired).toEqual([
      { input: { homeId: 'home-1', target: { chainId: 'chain-aldi' } } },
    ]);
  });

  it('hides a removed store, and adding it again shows it again', async () => {
    const remove = recordMock(RemoveUsualStoreDocument, {
      data: {
        removeUsualStore: {
          __typename: 'RemoveUsualStorePayload',
          usualStores: [{ __typename: 'UsualStore', id: banksville.id }],
        },
      },
    });
    const add = recordMock(AddUsualStoreDocument, {
      data: {
        addUsualStore: {
          __typename: 'AddUsualStorePayload',
          usualStores: listed(banksville, marketDistrict),
        },
      },
    });
    const { result } = renderHookWithApollo(useBoth, {
      operationMocks: [remove.mock, add.mock],
    });
    const market = {
      store: { id: 's2', name: 'Giant Eagle Market District' },
    };

    await settledInAct(() => result.current.writes.remove(market));
    expect(names(result.current.read.stores)).toEqual([
      'Giant Eagle Banksville',
    ]);

    await settledInAct(() => result.current.writes.add(market));
    expect(names(result.current.read.stores)).toEqual([
      'Giant Eagle Banksville',
      'Giant Eagle Market District',
    ]);
  });

  it('puts a store back when its removal is refused', async () => {
    const remove = recordMock(RemoveUsualStoreDocument, {
      data: {
        removeUsualStore: {
          __typename: 'ForbiddenError',
          code: ErrorCode.Forbidden,
          message: 'Not a member of this home',
        },
      },
    });
    const { result } = renderHookWithApollo(useBoth, {
      operationMocks: [remove.mock],
    });

    const saved = await settledInAct(() =>
      result.current.writes.remove({
        store: { id: 's2', name: 'Giant Eagle Market District' },
      }),
    );

    expect(saved).toBe(false);
    expect(names(result.current.read.stores)).toEqual([
      'Giant Eagle Banksville',
      'Giant Eagle Market District',
    ]);
    expect(alertService.alert).toHaveBeenCalled();
  });

  it('says why a 21st store is refused, and unpins it again', async () => {
    const pin = recordMock(UpdateUsualStoreDocument, {
      data: {
        updateUsualStore: {
          __typename: 'ValidationError',
          code: ErrorCode.ValidationFailed,
          message: 'Value is out of the permitted range',
          issues: [{ path: 'target' }],
        },
      },
    });
    const { result } = renderHookWithApollo(useBoth, {
      operationMocks: [pin.mock],
    });

    await settledInAct(() =>
      result.current.writes.setPinned(
        { store: { id: 's2', name: 'Giant Eagle Market District' } },
        true,
      ),
    );

    expect(alertService.alert).toHaveBeenCalledWith(
      'Too many stores',
      'You can keep up to 20 stores. Remove or unpin one, then try again.',
    );
    expect(rowFor(result.current.read.stores, 'store:s2')).toMatchObject({
      pinned: false,
    });
  });
});

describe("an answer's list", () => {
  const pinAnswering = (usualStores: object[]) =>
    recordMock(UpdateUsualStoreDocument, {
      data: {
        updateUsualStore: {
          __typename: 'UpdateUsualStorePayload',
          usualStores,
        },
      },
    });
  const pinBanksville = (writes: ReturnType<typeof useBoth>['writes']) =>
    writes.setPinned(
      { store: { id: 's1', name: 'Giant Eagle Banksville' } },
      true,
    );

  it("takes away the owner's rows it leaves out, as another member removed them", async () => {
    const { result } = renderHookWithApollo(useBoth, {
      operationMocks: [
        pinAnswering(listed({ ...banksville, pinned: true })).mock,
      ],
    });

    await settledInAct(() => pinBanksville(result.current.writes));

    expect(names(result.current.read.stores)).toEqual([
      'Giant Eagle Banksville',
    ]);
  });

  it('leaves them when it is full, as it may not fit them', async () => {
    const twenty = Array.from({ length: 20 }, (_, at) =>
      entry(`other-${at}`, `Other ${at}`),
    );
    const { result } = renderHookWithApollo(useBoth, {
      operationMocks: [pinAnswering(listed(...twenty)).mock],
    });

    await settledInAct(() => pinBanksville(result.current.writes));

    expect(rowFor(result.current.read.stores, 'store:s2')).toBeDefined();
  });

  it("leaves them when it is another owner's list", async () => {
    const { result } = renderHookWithApollo(useBoth, {
      operationMocks: [
        pinAnswering(
          listed(entry('s9', 'Elsewhere', { ownerHomeId: 'home-2' })),
        ).mock,
      ],
    });

    await settledInAct(() => pinBanksville(result.current.writes));

    expect(names(result.current.read.stores)).toEqual([
      'Giant Eagle Banksville',
      'Giant Eagle Market District',
    ]);
  });
});

describe('useUsualStoreWrites while offline', () => {
  const USER_ID = 'user-1';

  /** A client over `link`, behind the queue, with the device's rows attached. */
  const renderOver = (link: ApolloLink) => {
    const cache = makeCache();
    attachReplicaForSeeds(cache);
    const client = new ApolloClient({
      cache,
      link: ApolloLink.from([createQueueLink(), link]),
      defaultOptions: APOLLO_DEFAULT_OPTIONS,
    });
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(ApolloProvider, { client, children });
    return renderHook(useBoth, { wrapper }).result;
  };

  beforeEach(() => {
    useStore.setState({ isOnline: false, apiReachable: null });
  });

  afterEach(() => {
    queueStore.clearQueueForUser(USER_ID);
    useStore.setState({ user: null, isOnline: true, apiReachable: null });
  });

  // Replayed in this order, the server ends with the store unpinned.
  it('queues a pin and an unpin in order, and keeps the rows as tapped', async () => {
    const result = renderOver(new MockLink([]));
    const market = { store: { id: 's2', name: 'Giant Eagle Market District' } };

    await settledInAct(async () => {
      await result.current.writes.setPinned(market, true);
      await result.current.writes.setPinned(market, false);
    });

    const target = { storeId: 's2' };
    expect(
      queueStore
        .getMutationsForUser(USER_ID)
        .map(m => [m.operationName, m.variables]),
    ).toEqual([
      [
        'UpdateUsualStore',
        { input: { homeId: 'home-1', target, pinned: true } },
      ],
      [
        'UpdateUsualStore',
        { input: { homeId: 'home-1', target, pinned: false } },
      ],
    ]);
    expect(rowFor(result.current.read.stores, 'store:s2')).toMatchObject({
      pinned: false,
    });
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('adds a typed store at once, kept while it waits', async () => {
    const result = renderOver(new MockLink([]));

    await settledInAct(() =>
      result.current.writes.add({ store: { id: 's7', name: 'Corner Grocer' } }),
    );

    expect(rowFor(result.current.read.stores, 'store:s7')).toMatchObject({
      addedVia: UsualStoreSource.Picked,
    });
    expect(
      queueStore.getMutationsForUser(USER_ID).map(m => m.operationName),
    ).toEqual(['AddUsualStore']);
  });

  describe('online, with an earlier write still queued', () => {
    const sent: (string | undefined)[] = [];
    const networkDown = new ApolloLink(
      operation =>
        new Observable(observer => {
          sent.push(operation.operationName);
          observer.error(new NetworkRequestError('Network request failed'));
        }),
    );

    beforeEach(() => {
      sent.length = 0;
      useStore.setState({ isOnline: true, apiReachable: true });
      queueStore.setCurrentUserId(USER_ID);
    });

    afterEach(() => {
      queueStore.clearCurrentUserId();
    });

    // Sent ahead of the add, the removal would find nothing and the add's
    // replay would put the store back.
    it('keeps a removal behind the add the network failed', async () => {
      const result = renderOver(networkDown);
      const giantEagle = { store: { id: 's9', name: 'Giant Eagle' } };

      await settledInAct(async () => {
        await result.current.writes.add(giantEagle);
        await result.current.writes.remove(giantEagle);
      });

      expect(sent).toEqual(['AddUsualStore']);
      expect(
        queueStore.getMutationsForUser(USER_ID).map(m => m.operationName),
      ).toEqual(['AddUsualStore', 'RemoveUsualStore']);
    });

    // The check-in adds its store on replay, so a removal sent ahead of it
    // would be undone.
    it('keeps a removal behind the check-in that adds the store', async () => {
      const result = renderOver(networkDown);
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

      expect(sent).toEqual([]);
      expect(
        queueStore.getMutationsForUser(USER_ID).map(m => m.operationName),
      ).toEqual(['CreateReceiptCheckIn', 'RemoveUsualStore']);
    });
  });
});
