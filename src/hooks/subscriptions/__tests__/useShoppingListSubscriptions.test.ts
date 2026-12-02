'use no memo';

import { captureOnData } from '#/test-utils/subscriptionCapture';
import { act } from '@testing-library/react-native';
import { makeCache } from '#apollo/cache';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import { drainTimers } from '#/test-utils/drainTimers';
import { useShoppingListSubscriptions } from '#features/shoppingList/hooks/useShoppingListSubscriptions';
import { MyShoppingListsEventsDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import {
  MutationType,
  ShoppingListSubtype,
} from '#graphql/generated/schemaTypes';
import type { SubscriptionConfig } from '#services/subscriptions/types';
import type { RootState } from '#store/index';
import { clearPositions, holdPosition } from '#apollo/feed/feedPositions';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';

type MockBatchCache = {
  batch: jest.Mock;
};

const mockRegister = jest.fn().mockReturnValue({});
const mockIsParentDeleting = jest.fn().mockReturnValue(false);
jest.mock('#services/subscriptions/SubscriptionService', () => ({
  subscriptionService: {
    register: (config: SubscriptionConfig) => mockRegister(config),
    isParentDeleting: (entityId: string) => mockIsParentDeleting(entityId),
  },
}));

jest.mock('#services/subscriptions/types', () => ({
  CacheStrategy: { NONE: 'NONE' },
}));

jest.mock('#store/useAppStore', () => {
  const getState = () =>
    ({ selectedShoppingListId: 'list-1' } as Partial<RootState> as RootState);
  return {
    useAppStore: jest.fn(
      <T>(selector: (state: RootState) => T): T => selector(getState()),
    ),
    useSelectedShoppingListId: jest.fn(() => getState().selectedShoppingListId),
    // The change feed's flag reads the user; none skips the server's flags.
    useUser: jest.fn(() => null),
    // Transport recovery reads connectivity; a partial factory here would
    // otherwise make every subscription in this suite throw on mount.
    useIsOnline: jest.fn(() => true),
  };
});

jest.mock('#entities/shoppingList/connections', () => ({
  removeFromShoppingListItemsConnection: jest.fn(),
  moveShoppingListItemToPurchased: jest.fn(),
  moveShoppingListItemToUnpurchased: jest.fn(),
  clearAllPurchasedItemsFromCache: jest.fn(),
  addNewItemToShoppingListCache: jest.fn(),
}));

jest.mock('#apollo/utils/cacheUpdaters', () => ({
  ...jest.requireActual('#apollo/utils/cacheUpdaters'),
  createAddToQueryConnectionUpdater: jest.fn(() => jest.fn()),
  createRemoveFromQueryConnectionUpdater: jest.fn(() => jest.fn()),
  createAddToMeConnectionUpdater: jest.fn(() => jest.fn()),
  createRemoveFromMeConnectionUpdater: jest.fn(() => jest.fn()),
  createAddToParentConnectionUpdater: jest.fn(() => jest.fn()),
  createRemoveFromParentConnectionUpdater: jest.fn(() => jest.fn()),
  safeEvict: jest.fn(),
  safeEvictMany: jest.fn(),
}));

const mockUseAppStore = require('#store/useAppStore').useAppStore;

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

beforeEach(() => {
  jest.clearAllMocks();
  mockRegister.mockReturnValue({});
  mockIsParentDeleting.mockReturnValue(false);
  mockUseAppStore.mockImplementation(
    <T>(selector: (state: RootState) => T): T =>
      selector({
        selectedShoppingListId: 'list-1',
      } as Partial<RootState> as RootState),
  );
});

describe('useShoppingListSubscriptions', () => {
  it('registers MyShoppingListsEvents subscription with correct config', () => {
    renderHookWithApollo(() => useShoppingListSubscriptions('user-1'));

    expect(mockRegister).toHaveBeenCalledWith(
      expect.objectContaining({
        document: MyShoppingListsEventsDocument,
        entityType: 'ShoppingList',
        enableDeduplication: true,
        userId: 'user-1',
      }),
    );
  });

  it('mounts without error when no selectedShoppingListId', () => {
    const {
      useAppStore,
      useSelectedShoppingListId,
    } = require('#store/useAppStore');
    useAppStore.mockImplementationOnce(
      <T>(selector: (state: RootState) => T): T =>
        selector({
          selectedShoppingListId: null,
        } as Partial<RootState> as RootState),
    );
    useSelectedShoppingListId.mockReturnValueOnce(null);

    renderHookWithApollo(() => useShoppingListSubscriptions('user-1'));

    expect(mockRegister).toHaveBeenCalledWith(
      expect.objectContaining({
        document: MyShoppingListsEventsDocument,
      }),
    );
  });

  it('reads a created item back before adding it', async () => {
    const {
      addNewItemToShoppingListCache,
    } = require('#entities/shoppingList/connections');

    const getOnData = captureOnData(mockRegister);
    renderHookWithApollo(() => useShoppingListSubscriptions('user-1'));

    const mockCache: MockBatchCache = {
      batch: jest.fn(
        ({ update }: { update: (cache: MockBatchCache) => void }) =>
          update(mockCache),
      ),
    };
    // The event carries only the id; the values come from the read-back.
    const mockClient = {
      cache: mockCache,
      query: jest.fn().mockResolvedValue({
        data: {
          shoppingListItemsByIds: [
            { __typename: 'ShoppingListItem', id: 'i1' },
          ],
        },
      }),
    };

    await act(async () => {
      getOnData()(
        {
          subtype: 'ITEMS_CHANGED',
          mutation: 'CREATED',
          node: { __typename: 'ShoppingListItem', id: 'i1' },
          listId: 'list-1',
          actorUserId: 'other-user',
          updatedFields: [],
        },
        mockClient,
      );
    });

    // Read-backs gather for 150 ms before one by-ids read.
    await drainTimers();
    expect(addNewItemToShoppingListCache).toHaveBeenCalled();
    expect(mockClient.query).toHaveBeenCalledWith(
      expect.objectContaining({ variables: { ids: ['i1'] } }),
    );
  });

  it('skips self-echo for MyShoppingListsEvents item changes', () => {
    const {
      addNewItemToShoppingListCache,
    } = require('#entities/shoppingList/connections');

    const getOnData = captureOnData(mockRegister);
    renderHookWithApollo(() => useShoppingListSubscriptions('user-1'));

    const mockClient = { cache: { batch: jest.fn() } };
    getOnData()(
      {
        subtype: 'ITEMS_CHANGED',
        mutation: 'CREATED',
        node: { __typename: 'ShoppingListItem', id: 'i1' },
        listId: 'list-1',
        actorUserId: 'user-1',
      },
      mockClient,
    );

    expect(addNewItemToShoppingListCache).not.toHaveBeenCalled();
  });

  it('ignores item events for lists other than the selected one', () => {
    const {
      addNewItemToShoppingListCache,
    } = require('#entities/shoppingList/connections');

    const getOnData = captureOnData(mockRegister);
    renderHookWithApollo(() => useShoppingListSubscriptions('user-1'));

    const mockClient = { cache: { batch: jest.fn() } };
    getOnData()(
      {
        subtype: 'ITEMS_CHANGED',
        mutation: 'CREATED',
        node: { __typename: 'ShoppingListItem', id: 'i1' },
        listId: 'list-other',
        actorUserId: 'other-user',
      },
      mockClient,
    );

    expect(addNewItemToShoppingListCache).not.toHaveBeenCalled();
  });

  it('handles Deleted mutation without animation', () => {
    const {
      removeFromShoppingListItemsConnection,
    } = require('#entities/shoppingList/connections');

    const getOnData = captureOnData(mockRegister);
    renderHookWithApollo(() => useShoppingListSubscriptions('user-1'));

    const mockCache: MockBatchCache = {
      batch: jest.fn(
        ({ update }: { update: (cache: MockBatchCache) => void }) =>
          update(mockCache),
      ),
    };
    const mockClient = { cache: mockCache };

    getOnData()(
      {
        subtype: 'ITEMS_CHANGED',
        mutation: 'DELETED',
        node: { __typename: 'ShoppingListItem', id: 'i1' },
        listId: 'list-1',
        actorUserId: 'other-user',
      },
      mockClient,
    );

    expect(removeFromShoppingListItemsConnection).toHaveBeenCalled();
  });

  it('handles ITEMS_BATCH_CLEARED payload', () => {
    const {
      clearAllPurchasedItemsFromCache,
    } = require('#entities/shoppingList/connections');

    const getOnData = captureOnData(mockRegister);
    renderHookWithApollo(() => useShoppingListSubscriptions('user-1'));

    const mockClient = { cache: {} };
    getOnData()(
      {
        subtype: 'ITEMS_BATCH_CLEARED',
        clearedItemIds: ['i1', 'i2'],
        listId: 'list-1',
        actorUserId: 'other-user',
      },
      mockClient,
    );

    expect(clearAllPurchasedItemsFromCache).toHaveBeenCalledWith(
      mockClient.cache,
      'list-1',
      ['i1', 'i2'],
    );
  });

  it('ignores ITEMS_BATCH_CLEARED for lists other than the selected one', () => {
    const {
      clearAllPurchasedItemsFromCache,
    } = require('#entities/shoppingList/connections');

    const getOnData = captureOnData(mockRegister);
    renderHookWithApollo(() => useShoppingListSubscriptions('user-1'));

    const mockClient = { cache: {} };
    getOnData()(
      {
        subtype: 'ITEMS_BATCH_CLEARED',
        clearedItemIds: ['i1', 'i2'],
        listId: 'list-other',
        actorUserId: 'other-user',
      },
      mockClient,
    );

    expect(clearAllPurchasedItemsFromCache).not.toHaveBeenCalled();
  });

  it('evicts list entity when parent is deleting (LIST_UPDATED)', () => {
    // The LIST_UPDATED branch calls isParentDeleting(node.id) which returns
    // true → safeEvict is invoked.
    mockIsParentDeleting.mockReturnValue(true);

    const getOnData = captureOnData(mockRegister);
    renderHookWithApollo(() => useShoppingListSubscriptions('user-1'));

    const mockCache = {
      identify: jest.fn().mockReturnValue('ShoppingList:list-1'),
      evict: jest.fn(),
      gc: jest.fn(),
    };
    const mockClient = { cache: mockCache };

    getOnData()(
      {
        subtype: 'LIST_UPDATED',
        node: { __typename: 'ShoppingList', id: 'list-1' },
        listId: 'list-1',
        actorUserId: 'user-1',
      },
      mockClient,
    );

    const { safeEvict } = require('#apollo/utils/cacheUpdaters');
    expect(safeEvict).toHaveBeenCalledWith(mockCache, 'ShoppingList', 'list-1');
  });

  describe('a list change made elsewhere', () => {
    const listUpdated = {
      subtype: 'LIST_UPDATED',
      mutation: MutationType.Updated,
      node: { __typename: 'ShoppingList', id: 'list-1' },
      listId: 'list-1',
      actorUserId: 'user-2',
    };
    const heldList = () => ({
      cache: { readFragment: jest.fn().mockReturnValue({ id: 'list-1' }) },
      query: jest.fn().mockResolvedValue({ data: {} }),
    });

    afterEach(() => clearPositions());

    it('reads the list’s totals back for a list the feed does not hold', () => {
      const getOnData = captureOnData(mockRegister);
      renderHookWithApollo(() => useShoppingListSubscriptions('user-1'));
      const client = heldList();

      getOnData()(listUpdated, client);

      expect(client.query).toHaveBeenCalledTimes(1);
    });

    it('leaves the totals to the pull, for a list the feed holds', () => {
      holdPosition('list-1', {
        kind: SyncScopeKind.ShoppingList,
        cursor: 'kept',
        snapshotAt: 0,
      });
      const getOnData = captureOnData(mockRegister);
      renderHookWithApollo(() => useShoppingListSubscriptions('user-1'));
      const client = heldList();

      getOnData()(listUpdated, client);

      expect(client.query).not.toHaveBeenCalled();
    });
  });

  it('removes a deleted item as the event arrives, with no deferral', () => {
    const {
      removeFromShoppingListItemsConnection,
    } = require('#entities/shoppingList/connections');

    const getOnData = captureOnData(mockRegister);
    renderHookWithApollo(() => useShoppingListSubscriptions('user-1'));

    const mockCache: MockBatchCache = {
      batch: jest.fn(
        ({ update }: { update: (cache: MockBatchCache) => void }) =>
          update(mockCache),
      ),
    };
    const mockClient = { cache: mockCache };

    getOnData()(
      {
        subtype: 'ITEMS_CHANGED',
        mutation: 'DELETED',
        node: { __typename: 'ShoppingListItem', id: 'i1' },
        listId: 'list-1',
        actorUserId: 'other-user',
      },
      mockClient,
    );

    // Synchronously — a deferred write dropped a second event for the same row.
    expect(removeFromShoppingListItemsConnection).toHaveBeenCalledWith(
      mockCache,
      'list-1',
      'i1',
      { evictItem: true },
    );
  });
});

describe('useShoppingListSubscriptions: another device toggles a row twice', () => {
  it('applies both moves, in order — the second event is not dropped', async () => {
    const {
      moveShoppingListItemToPurchased,
      moveShoppingListItemToUnpurchased,
    } = require('#entities/shoppingList/connections');
    const fetchModule = require('#services/subscriptions/fetchEventEntity');
    const fetchSpy = jest
      .spyOn(fetchModule, 'fetchEventEntity')
      .mockResolvedValue({ shoppingListItemsByIds: [{ id: 'i1' }] });

    const getOnData = captureOnData(mockRegister);
    renderHookWithApollo(() => useShoppingListSubscriptions('user-1'));

    const mockCache: MockBatchCache = {
      batch: jest.fn(
        ({ update }: { update: (cache: MockBatchCache) => void }) =>
          update(mockCache),
      ),
    };
    const event = (mutation: string) => ({
      subtype: 'ITEMS_CHANGED',
      mutation,
      node: { __typename: 'ShoppingListItem', id: 'i1' },
      listId: 'list-1',
      actorUserId: 'other-user',
      updatedFields: ['isPurchased'],
    });

    // Back to back, faster than any animation could run.
    getOnData()(event('ITEM_COMPLETED'), { cache: mockCache });
    getOnData()(event('ITEM_UNCOMPLETED'), { cache: mockCache });
    await drainTimers();
    expect(moveShoppingListItemToUnpurchased).toHaveBeenCalled();

    expect(moveShoppingListItemToPurchased).toHaveBeenCalledTimes(1);
    expect(moveShoppingListItemToUnpurchased).toHaveBeenCalledTimes(1);
    expect(
      moveShoppingListItemToPurchased.mock.invocationCallOrder[0],
    ).toBeLessThan(
      moveShoppingListItemToUnpurchased.mock.invocationCallOrder[0],
    );
    fetchSpy.mockRestore();
  });
});

describe('useShoppingListSubscriptions: event envelope and the cache', () => {
  it('keeps the envelope out of the cache, so an event for a just-deleted row cannot re-create it', async () => {
    // The server echoes our own delete before the mutation resolves, while the
    // row is already evicted. A cacheable subscription would normalise
    // `node { id }` into a bare ShoppingListItem and leave the list query
    // incomplete — see `__tests__/apollo/subscriptionEnvelopeWrite.test.ts`.
    const cache = makeCache();
    const event = jest.fn(() => ({
      data: {
        myShoppingListsEvents: {
          subtype: ShoppingListSubtype.ItemsChanged,
          mutation: MutationType.ItemRemoved,
          listId: 'list-1',
          originatorClientId: 'device_other',
          actorUserId: 'user-2',
          updatedFields: [],
          clearedItemIds: [],
          node: { __typename: 'ShoppingListItem', id: 'item-1' },
        },
      },
    }));
    renderHookWithApollo(() => useShoppingListSubscriptions('user-1'), {
      cache,
      operationMocks: [
        { request: { query: MyShoppingListsEventsDocument }, result: event },
      ],
    });

    await drainTimers();

    expect(event).toHaveBeenCalledTimes(1);
    expect(cache.extract()['ShoppingListItem:item-1']).toBeUndefined();
    expect(cache.extract().ROOT_SUBSCRIPTION).toBeUndefined();
  });
});
