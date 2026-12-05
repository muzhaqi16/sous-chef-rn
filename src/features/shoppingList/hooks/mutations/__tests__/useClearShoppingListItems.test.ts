import { ErrorCode } from '#graphql/generated/schemaTypes';
import { act } from '@testing-library/react-native';
import {
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import { BulkRemoveItemsFromShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { alertService } from '#services/alertService';
import { useClearShoppingListItems } from '../useClearShoppingListItems';

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

beforeEach(() => {
  jest.clearAllMocks();
});

interface TestClearItem {
  id: string;
  itemName: string;
  purchaseInfo: { isPurchased: boolean };
}

function createItem(overrides: Partial<TestClearItem> = {}): TestClearItem {
  return {
    id: 'item-1',
    itemName: 'Milk',
    purchaseInfo: { isPurchased: false },
    ...overrides,
  };
}

const clearing = ({ held = false }: { held?: boolean } = {}) =>
  recordMock(BulkRemoveItemsFromShoppingListDocument, {
    held,
    data: {
      bulkRemoveItemsFromShoppingList: {
        __typename: 'BulkRemoveItemsFromShoppingListPayload',
        summary: { total: 1, succeeded: 1, failed: 0, skipped: 0 },
        shoppingListItems: [{ id: 'item-1' }],
      },
    },
  });

const refusedClear = () =>
  recordMock(BulkRemoveItemsFromShoppingListDocument, {
    data: {
      bulkRemoveItemsFromShoppingList: {
        __typename: 'ValidationError',
        code: ErrorCode.ValidationFailed,
        message: 'nope',
        issues: [{ path: 'ids' }],
      },
    },
  }).mock;

describe('useClearShoppingListItems', () => {
  it('does nothing when listId is null', async () => {
    const clear = clearing();
    const { result } = renderHookWithApollo(
      () =>
        useClearShoppingListItems({
          listId: null,
          unpurchasedItems: [],
          purchasedItems: [createItem({ purchaseInfo: { isPurchased: true } })],
        }),
      { operationMocks: [clear.mock] },
    );

    await drained(() => result.current.clearItems(true));

    expect(clear.fired).toEqual([]);
  });

  it('does nothing when no target items exist (purchased=true but none purchased)', async () => {
    const clear = clearing();
    const { result } = renderHookWithApollo(
      () =>
        useClearShoppingListItems({
          listId: 'list-1',
          unpurchasedItems: [
            createItem({ purchaseInfo: { isPurchased: false } }),
          ],
          purchasedItems: [],
        }),
      { operationMocks: [clear.mock] },
    );

    await drained(() => result.current.clearItems(true));

    expect(clear.fired).toEqual([]);
  });

  it('clears purchased items from cache and fires mutation', async () => {
    const clear = clearing();
    const { result } = renderHookWithApollo(
      () =>
        useClearShoppingListItems({
          listId: 'list-1',
          unpurchasedItems: [
            createItem({ id: 'item-2', purchaseInfo: { isPurchased: false } }),
          ],
          purchasedItems: [
            createItem({ id: 'item-1', purchaseInfo: { isPurchased: true } }),
            createItem({ id: 'item-3', purchaseInfo: { isPurchased: true } }),
          ],
        }),
      { operationMocks: [clear.mock] },
    );

    await drained(() => result.current.clearItems(true));

    // P2-16: the mutation replays the exact captured ids (matching the
    // optimistically-cleared set), not a re-evaluated `purchased` filter.
    expect(clear.fired).toContainEqual({
      input: {
        shoppingListId: 'list-1',
        ids: ['item-1', 'item-3'],
      },
    });
  });

  it('clears unpurchased items from cache and fires mutation', async () => {
    const clear = clearing();
    const { result } = renderHookWithApollo(
      () =>
        useClearShoppingListItems({
          listId: 'list-1',
          unpurchasedItems: [
            createItem({ id: 'item-1', purchaseInfo: { isPurchased: false } }),
            createItem({ id: 'item-3', purchaseInfo: { isPurchased: false } }),
          ],
          purchasedItems: [
            createItem({ id: 'item-2', purchaseInfo: { isPurchased: true } }),
          ],
        }),
      { operationMocks: [clear.mock] },
    );

    await drained(() => result.current.clearItems(false));

    // P2-16: id-based replay, matching the optimistically-cleared set.
    expect(clear.fired).toContainEqual({
      input: {
        shoppingListId: 'list-1',
        ids: ['item-1', 'item-3'],
      },
    });
  });

  it('prevents concurrent calls via isClearingRef guard', async () => {
    // The first clear is held in flight while the second starts: the
    // isClearingRef guard rejects it without firing a second mutation.
    const clear = clearing({ held: true });
    const { result } = renderHookWithApollo(
      () =>
        useClearShoppingListItems({
          listId: 'list-1',
          unpurchasedItems: [],
          purchasedItems: [
            createItem({ id: 'item-1', purchaseInfo: { isPurchased: true } }),
          ],
        }),
      { operationMocks: [clear.mock] },
    );

    let first: Promise<unknown> = Promise.resolve();
    await act(async () => {
      first = result.current.clearItems(true);
    });
    await drainTimers();
    expect(clear.fired).toHaveLength(1);

    await drained(() => result.current.clearItems(true));
    await drained(async () => {
      clear.release();
      await first;
    });

    expect(clear.fired).toHaveLength(1);
  });

  it('alerts when the clear is rejected (union error)', async () => {
    const { result } = renderHookWithApollo(
      () =>
        useClearShoppingListItems({
          listId: 'list-1',
          unpurchasedItems: [],
          purchasedItems: [
            createItem({ id: 'item-1', purchaseInfo: { isPurchased: true } }),
          ],
        }),
      { operationMocks: [refusedClear()] },
    );

    await drained(() => result.current.clearItems(true));

    // A server refusal surfaces one alert, not a silent revert.
    expect(alertService.alert).toHaveBeenCalledTimes(1);
  });
});
