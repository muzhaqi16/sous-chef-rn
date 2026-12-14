import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { theReference } from '#/test-utils/builders/reference';
import { aListLine, aShoppingList } from '#/test-utils/builders/shoppingList';
import { drained } from '#/test-utils/drainTimers';
import type {
  LineEdit,
  ShownLabels,
} from '#entities/shoppingList/domain/lineAdd';
import {
  AddItemToShoppingListDocument,
  UpdateShoppingListItemDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { toastService } from '#services/toastService';
import { getDeviceDecimalSeparator } from '#utils/deviceLocale';
import { isRecord } from '#utils/isRecord';
import { usePaginatedShoppingItems } from '../usePaginatedShoppingItems';
import { useShoppingListItemWrites } from '../useShoppingListItemWrites';

jest.mock('#utils/deviceLocale', () => ({
  ...jest.requireActual('#utils/deviceLocale'),
  getDeviceDecimalSeparator: jest.fn(() => '.'),
}));

jest.mock('#services/errorService');

/** Milk on `list-1`, as the edit form opens on it. */
const groceries = aShoppingList({
  id: 'list-1',
  lines: [aListLine({ id: 'item-1', name: 'Milk', quantity: 1 })],
});

const EDIT = { itemName: 'Oat milk', notes: 'organic' };
const NO_LABELS: ShownLabels = { brand: '', store: '' };

/** A server that has not taken the edits yet: each waits in the queue. */
const queuing = () =>
  new EdgeServer().answers(UpdateShoppingListItemDocument, {
    updateShoppingListItem: null,
  });

/** The edit form's writes, over the line the device holds. */
const editing = (server: EdgeServer) =>
  renderHookOnDevice(() => useShoppingListItemWrites('list-1', 'item-1'), {
    seed: [
      groceries,
      // The units an edit picks.
      theReference({
        units: [
          { id: 'unit-1', symbol: 'can' },
          { id: 'unit-2', symbol: 'g' },
        ],
      }),
    ],
    link: server.link,
  }).result;

type Writes = ReturnType<typeof editing>;

const edit = (writes: Writes, change: LineEdit, labels = NO_LABELS) =>
  drained(() => writes.current.updateItem('item-1', change, labels, jest.fn()));

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  jest.mocked(getDeviceDecimalSeparator).mockReturnValue('.');
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useShoppingListItemWrites.updateItem', () => {
  it('opens on the line the device holds', () => {
    const writes = editing(queuing());

    expect(writes.current.itemState).toBe('ready');
    expect(writes.current.itemData).toMatchObject({
      id: 'item-1',
      itemName: 'Milk',
      quantity: 1,
    });
  });

  it('shows the edit at once, and keeps it while it waits to be sent', async () => {
    const writes = editing(queuing());

    const stands = await edit(writes, { quantity: '1 1/2', ...EDIT });

    expect(stands).toBe(true);
    expect(writes.current.itemData).toMatchObject({
      ...EDIT,
      quantity: 1.5,
      quantityInput: '1 1/2',
    });
  });

  it('reads the API text it sends as API text on a comma device', async () => {
    jest.mocked(getDeviceDecimalSeparator).mockReturnValue(',');
    const writes = editing(queuing());

    await edit(writes, { quantity: '1.250' });

    expect(writes.current.itemData).toMatchObject({
      quantity: 1.25,
      quantityInput: '1.250',
    });
  });

  it('shows the line as it was when the server refuses the edit', async () => {
    const writes = editing(
      new EdgeServer().answers(UpdateShoppingListItemDocument, {
        updateShoppingListItem: {
          __typename: 'ValidationError',
          code: ErrorCode.ValidationFailed,
          message: 'refused',
          issues: [],
        },
      }),
    );
    const before = writes.current.itemData;

    const stands = await edit(writes, EDIT);

    expect(stands).toBe(false);
    expect(writes.current.itemData).toMatchObject({
      itemName: 'Milk',
      notes: before?.notes,
    });
  });
});

describe('useShoppingListItemWrites.updateItem, nested fields', () => {
  it('shows a price, a store and a picked brand at once', async () => {
    const writes = editing(queuing());

    await edit(
      writes,
      {
        pricing: { estimatedPrice: { amount: 4.5, currencyCode: 'USD' } },
        storePrefs: { preferredStoreId: 'store-1' },
        brand: { id: 'brand-1' },
      },
      { ...NO_LABELS, brand: 'Sunrise', store: 'Corner Shop' },
    );

    expect(writes.current.itemData).toMatchObject({
      estimatedPrice: { amount: 4.5, currencyCode: 'USD' },
      preferredStore: { id: 'store-1', name: 'Corner Shop' },
      brand: { id: 'brand-1', name: 'Sunrise' },
    });
  });

  it('shows a typed brand under an id of its own', async () => {
    const writes = editing(queuing());

    await edit(
      writes,
      { brand: { name: 'Sunrise' } },
      { ...NO_LABELS, brand: 'Sunrise' },
    );

    expect(writes.current.itemData?.brand).toEqual({
      id: expect.any(String),
      name: 'Sunrise',
    });
  });

  it('shows a picked unit and its label, and a new package size', async () => {
    const writes = editing(queuing());

    await edit(
      writes,
      {
        unit: { id: 'unit-1' },
        unitLabel: 'cans',
        netWeight: { netWeight: 500, netWeightUnitId: 'unit-2' },
      },
      NO_LABELS,
    );

    expect(writes.current.itemData).toMatchObject({
      unitLabel: 'cans',
      unitId: 'unit-1',
      netWeight: 500,
      netWeightUnit: { id: 'unit-2', symbol: 'g' },
    });
  });

  it('clears what the edit cleared', async () => {
    const writes = editing(queuing());
    await edit(
      writes,
      {
        brand: { id: 'brand-1' },
        unit: { id: 'unit-1' },
        unitLabel: 'cans',
        netWeight: { netWeight: 500, netWeightUnitId: 'unit-2' },
        storePrefs: { preferredStoreId: 'store-1' },
      },
      { brand: 'Sunrise', store: 'Corner Shop' },
    );

    await edit(writes, {
      brand: null,
      unit: null,
      netWeight: { netWeight: null },
      storePrefs: { preferredStoreId: null },
    });

    expect(writes.current.itemData).toMatchObject({
      brand: null,
      unitId: null,
      unitLabel: null,
      netWeight: null,
      netWeightUnit: null,
      preferredStore: null,
    });
  });
});

/** The id the device minted for the line it sent. */
const sentLineId = (variables: Record<string, unknown>) => {
  const input = isRecord(variables.input) ? variables.input : {};
  const [sent] = Array.isArray(input.items) ? input.items : [];
  return isRecord(sent) ? String(sent.id) : '';
};

/** Adds each line under its minted id, naming `servedItemId`. */
const adds = (
  server: EdgeServer,
  { servedItemId = 'item-sauce', wasPackageSizeCleared = false } = {},
) =>
  server.answersFrom(AddItemToShoppingListDocument, variables => ({
    addItemsToShoppingList: {
      __typename: 'AddItemsToShoppingListPayload',
      results: [
        {
          index: 0,
          didSucceed: true,
          wasPackageSizeCleared: wasPackageSizeCleared,
          item: {
            id: sentLineId(variables),
            version: 1,
            shoppingList: { id: 'list-1' },
            item: { id: servedItemId },
            purchaseInfo: { isPurchased: false },
          },
        },
      ],
    },
  }));

/** The add form's writes, beside the item each line on the list names. */
const adding = (server: EdgeServer) =>
  renderHookOnDevice(
    () => ({
      writes: useShoppingListItemWrites('list-1', undefined),
      named: usePaginatedShoppingItems({
        listId: 'list-1',
      }).state.unpurchased.items.map(line => line.item?.id),
    }),
    { seed: [aShoppingList({ id: 'list-1' })], link: server.link },
  ).result;

describe('useShoppingListItemWrites.createItem', () => {
  const sauce = {
    item: { inline: { id: 'item-sauce', name: 'Pasta sauce' } },
    quantity: '1',
  };

  it('says so when an add leaves the line it joined with no package size', async () => {
    const add = adding(adds(new EdgeServer(), { wasPackageSizeCleared: true }));

    await drained(() =>
      add.current.writes.createItem(
        { itemName: 'Pasta sauce', quantity: 1 },
        { ...sauce, netWeight: { netWeight: 22, netWeightUnitId: 'u-oz' } },
      ),
    );

    expect(toastService.info).toHaveBeenCalledWith(
      'This item was already on the list with a different package size, so the line no longer records one.',
    );
  });

  it('says nothing when the line keeps its size', async () => {
    const add = adding(adds(new EdgeServer()));

    await drained(() =>
      add.current.writes.createItem(
        { itemName: 'Pasta sauce', quantity: 1 },
        sauce,
      ),
    );

    expect(toastService.info).not.toHaveBeenCalled();
  });
});

describe('useShoppingListItemWrites.createItem, for a typed name', () => {
  const typed = { inline: { id: 'item-minted', name: 'Cubanelle pepper' } };

  it('re-points a typed item the API matched to one it holds', async () => {
    const server = adds(new EdgeServer(), { servedItemId: 'item-held' });
    server.holds(AddItemToShoppingListDocument);
    const add = adding(server);

    act(() => {
      void add.current.writes.createItem(
        { itemName: 'Cubanelle pepper', quantity: 1 },
        { item: typed, quantity: '1' },
      );
    });
    await server.receives(AddItemToShoppingListDocument);

    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([
      {
        input: expect.objectContaining({
          items: [expect.objectContaining({ item: typed })],
        }),
      },
    ]);
    expect(add.current.named).toEqual(['item-minted']);

    await server.release();

    expect(add.current.named).toEqual(['item-held']);
  });

  it('keeps the item the API created under the minted id', async () => {
    const add = adding(adds(new EdgeServer(), { servedItemId: 'item-minted' }));

    await drained(() =>
      add.current.writes.createItem(
        { itemName: 'Cubanelle pepper', quantity: 1 },
        { item: typed, quantity: '1' },
      ),
    );

    expect(add.current.named).toEqual(['item-minted']);
  });
});
