import { act } from '@testing-library/react-native';
import {
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { useAddShoppingItem } from '../useAddShoppingItem';
import { createLocalShoppingListItem } from '#entities/shoppingList/items';
import { AddItemToShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { alertService } from '#services/alertService';
import { getDeviceDecimalSeparator } from '#utils/deviceLocale';

// The response mirrors the real batch payload the hook reads
// (`addItemsToShoppingList.results[0].item`) so it settles as a success. `variables: () => true` because
// the hook mints the row's cuid id itself.
const addItemMock = () =>
  recordMock(AddItemToShoppingListDocument, {
    data: {
      addItemsToShoppingList: {
        __typename: 'AddItemsToShoppingListPayload',
        results: [
          {
            success: true,
            item: { id: 'srv-1' },
          },
        ],
      },
    },
  });

jest.mock('#entities/shoppingList/items', () => {
  const actual = jest.requireActual('#entities/shoppingList/items');
  return {
    ...actual,
    // Signature: (id, fields) => entity (the cuid is baked straight in).
    createLocalShoppingListItem: jest.fn(
      (id: string, fields: { itemName?: string }) => ({
        __typename: 'ShoppingListItem',
        id,
        itemName: fields?.itemName ?? '',
      }),
    ),
  };
});

jest.mock('#utils/deviceLocale', () => ({
  ...jest.requireActual('#utils/deviceLocale'),
  getDeviceDecimalSeparator: jest.fn(() => '.'),
}));

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getDeviceDecimalSeparator).mockReturnValue('.');
});

describe('useAddShoppingItem', () => {
  it('returns addItem function', () => {
    const { result } = renderHookWithApollo(() =>
      useAddShoppingItem({ listId: 'list-1' }),
    );

    expect(typeof result.current.addItem).toBe('function');
  });

  it('sends the new line under a client-minted cuid id', async () => {
    const created = addItemMock();
    const { result } = renderHookWithApollo(
      () => useAddShoppingItem({ listId: 'list-1' }),
      { operationMocks: [created.mock] },
    );

    await act(async () => {
      await result.current.addItem({ itemName: 'Milk', quantity: 2 });
    });

    expect(created.fired).toHaveLength(1);
    const [fired] = created.fired;
    const [line] = (fired?.input as { items: { id: string }[] }).items;
    // Matches the server id validator (cuid2 or legacy cuid v1 / 24-char hex).
    expect(line?.id).toMatch(/^(?:[a-z][0-9a-z]{23,31}|[0-9a-fA-F]{24})$/);
  });

  it('sends the typed name inline under a minted item id, which the row names at once', async () => {
    const created = addItemMock();
    const { result } = renderHookWithApollo(
      () => useAddShoppingItem({ listId: 'list-1' }),
      { operationMocks: [created.mock] },
    );

    await act(async () => {
      await result.current.addItem({ itemName: 'Oat milk', quantity: 1 });
    });

    const [fired] = created.fired;
    const [line] = (
      fired?.input as { items: { item: { inline?: { id: string } } }[] }
    ).items;
    const mintedItemId = line?.item.inline?.id;
    expect(line?.item).toEqual({
      inline: { id: expect.any(String), name: 'Oat milk' },
    });
    expect(createLocalShoppingListItem).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ itemId: mintedItemId }),
    );
  });

  it('gives the optimistic row the fraction the form typed, not its leading number', async () => {
    const created = addItemMock();
    const { result } = renderHookWithApollo(
      () => useAddShoppingItem({ listId: 'list-1' }),
      { operationMocks: [created.mock] },
    );

    await act(async () => {
      await result.current.addItem({
        itemName: 'Flour',
        quantityInput: '1 1/2',
      });
    });

    expect(createLocalShoppingListItem).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ quantity: 1.5, quantityInput: '1 1/2' }),
    );
  });

  it('sends a comma-device quantity as API text', async () => {
    jest.mocked(getDeviceDecimalSeparator).mockReturnValue(',');
    const created = addItemMock();
    const { result } = renderHookWithApollo(
      () => useAddShoppingItem({ listId: 'list-1' }),
      { operationMocks: [created.mock] },
    );

    await act(async () => {
      await result.current.addItem({ itemName: 'Flour', quantityInput: '2,2' });
    });

    expect(created.fired).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({
          items: [expect.objectContaining({ quantity: '2.2' })],
        }),
      }),
    ]);
  });

  it('reports a queued add as added, so quick-add does not call it a failure', async () => {
    const queued = recordMock(AddItemToShoppingListDocument, {
      data: { addItemsToShoppingList: null },
    });
    const { result } = renderHookWithApollo(
      () => useAddShoppingItem({ listId: 'list-1' }),
      { operationMocks: [queued.mock] },
    );

    let added: boolean | undefined;
    await act(async () => {
      added = await result.current.addItem({ itemName: 'Milk' });
    });

    expect(added).toBe(true);
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('reverts and reports a refused add', async () => {
    const refused = recordMock(AddItemToShoppingListDocument, {
      data: {
        addItemsToShoppingList: {
          __typename: 'ForbiddenError',
          code: ErrorCode.Forbidden,
        },
      },
    });
    const { result } = renderHookWithApollo(
      () => useAddShoppingItem({ listId: 'list-1' }),
      { operationMocks: [refused.mock] },
    );

    let added: boolean | undefined;
    await act(async () => {
      added = await result.current.addItem({ itemName: 'Milk' });
    });

    expect(added).toBe(false);
    expect(alertService.alert).toHaveBeenCalledTimes(1);
  });

  it('does nothing when listId is missing', async () => {
    const created = addItemMock();
    const { result } = renderHookWithApollo(
      () => useAddShoppingItem({ listId: null }),
      { operationMocks: [created.mock] },
    );

    await act(async () => {
      await result.current.addItem({ itemName: 'Milk' });
    });

    expect(createLocalShoppingListItem).not.toHaveBeenCalled();
    expect(created.fired).toHaveLength(0);
  });
});
