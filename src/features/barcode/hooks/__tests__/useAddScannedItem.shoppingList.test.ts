import { act } from '@testing-library/react-native';
import { AddItemToShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import {
  renderHookWithApollo,
  type MockDataFor,
  type MockFor,
} from '#/test-utils/apolloMockProvider';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import type { ScannedItem } from '#features/barcode/types';
import { useAddScannedItem } from '../useAddScannedItem';

const LIST_ID = 'list-1';

const SCANNED: ScannedItem = {
  id: 'item-oats',
  conceptIds: [],
  name: 'Oats',
  upc: '0001',
  canEdit: false,
  canSuggest: true,
};

const addAnswer = (
  data: MockDataFor<typeof AddItemToShoppingListDocument>,
): MockFor<typeof AddItemToShoppingListDocument> => ({
  request: {
    query: AddItemToShoppingListDocument,
    variables: () => true,
  },
  result: { data },
});

describe('adding a scanned item to a shopping list', () => {
  it('names no line when the add is refused', async () => {
    const { result } = renderHookWithApollo(
      () => useAddScannedItem({ pantryId: undefined, shoppingListId: LIST_ID }),
      {
        operationMocks: [
          addAnswer({
            addItemsToShoppingList: {
              __typename: 'AddItemsToShoppingListPayload',
              results: [
                {
                  __typename: 'AddShoppingListItemOutcome',
                  index: 0,
                  success: false,
                  item: null,
                  failure: {
                    __typename: 'BatchElementFailure',
                    code: ErrorCode.Forbidden,
                    message: 'no',
                  },
                },
              ],
            },
          }),
        ],
      },
    );

    let added: { outcome: string; rowId: string | null } | undefined;
    await act(async () => {
      added = await result.current.addToShoppingList(SCANNED);
    });

    expect(added).toEqual({ outcome: 'reverted', rowId: null });
  });

  // The API lands an add for an item the list holds on that line: store mode
  // ticks the held line, not the one the device minted.
  it('names the line the server folded the scan into', async () => {
    const { result } = renderHookWithApollo(
      () => useAddScannedItem({ pantryId: undefined, shoppingListId: LIST_ID }),
      {
        operationMocks: [
          addAnswer({
            addItemsToShoppingList: {
              __typename: 'AddItemsToShoppingListPayload',
              results: [
                {
                  __typename: 'AddShoppingListItemOutcome',
                  index: 0,
                  success: true,
                  item: { __typename: 'ShoppingListItem', id: 'line-held' },
                },
              ],
            },
          }),
        ],
      },
    );

    let added: { outcome: string; rowId: string | null } | undefined;
    await act(async () => {
      added = await result.current.addToShoppingList(SCANNED);
    });

    expect(added).toEqual({ outcome: 'kept', rowId: 'line-held' });
  });
});
