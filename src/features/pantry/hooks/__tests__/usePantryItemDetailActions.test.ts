import { act } from '@testing-library/react-native';
import { AddItemToShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import { usePantryItem } from '#entities/pantryItem/pantryItemData';
import { usePaginatedShoppingItems } from '#features/shoppingList/hooks/usePaginatedShoppingItems';
import { holds, nextSaid, saidRecorded } from '#/test-utils/stockMessages';
import { translateIn } from '#i18n';
import { isRecord } from '#utils/isRecord';
import { todayKey } from '#utils/dateUtils';
import { addDaysToKey } from '#domain/dateKey';
import { alertService } from '#services/alertService';
import {
  ConvertExpiredPantryItemToWasteDocument,
  CorrectPantryItemPackageSizeDocument,
  DeletePantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import { usePantryItemDetailActions } from '../usePantryItemDetailActions';

const t = translateIn('pantry');

type Params = Parameters<typeof usePantryItemDetailActions>[0];

/** Three cups of milk in the first pantry, as the detail screen holds it. */
const milk = {
  id: 'item-1',
  pantryId: 'pantry-1',
  quantity: 3,
  heldQuantity: 3,
  minQuantity: null,
  restockQuantity: null,
  unitId: 'unit-1',
  unit: {
    id: 'unit-1',
    name: 'cups',
    symbol: 'c',
    type: 'VOLUME' as const,
    isDisplayedAsFraction: true,
    commonFractions: null,
    isContainer: false,
  },
  itemId: 'catalog-1',
  name: 'Milk',
  activeBatchCount: 0,
  storageState: 'REFRIGERATED' as const,
  storageLocationType: null,
  itemStorageState: 'AMBIENT' as const,
  wasPastDateWhenFrozen: false,
};

/** Milk in its pantry, jam in another, and the list things are added to. */
const stocked = (
  owner = 'pantry-1',
  held: Partial<PantryItemSeed> = {},
): Seed[] => [
  aPantry({
    id: owner,
    items: [aPantryItem({ id: 'item-1', name: 'Milk', ...held })],
  }),
  aPantry({
    id: 'pantry-other',
    items: [aPantryItem({ id: 'item-9', name: 'Jam' })],
  }),
  aShoppingList({ id: 'list-1' }),
];

const goBack = jest.fn();
const needsList = jest.fn();

/**
 * The screen's actions over what the device holds, beside the two stacks and
 * the list's lines to buy as the device shows them.
 */
function renderActions(
  over: Partial<Params> = {},
  { server = new EdgeServer(), seed = stocked() } = {},
) {
  const params: Params = {
    itemId: 'item-1',
    item: milk,
    selectedPantryId: 'pantry-1',
    selectedShoppingListId: 'list-1',
    goBack,
    onAddToShoppingListNeedsList: needsList,
    ...over,
  };
  const { result } = renderHookOnDevice(
    () => ({
      actions: usePantryItemDetailActions(params),
      milk: usePantryItem('item-1'),
      jam: usePantryItem('item-9'),
      toBuy: usePaginatedShoppingItems({ listId: 'list-1' }).state.unpurchased
        .items,
    }),
    { seed, link: server.link },
  );
  return { result, server };
}

/** The last alert, as the user reads it: its title, body and buttons. */
const lastAlert = () => {
  const call = jest.mocked(alertService.alert).mock.calls.at(-1);
  if (!call) throw new Error('no alert was shown');
  const [title, body, buttons] = call;
  return { title, body, buttons };
};

/** Presses the destructive button of the last alert. */
const confirm = () => {
  const button = lastAlert().buttons?.find(b => b.style === 'destructive');
  if (!button?.onPress)
    throw new Error('the alert offers no destructive button');
  act(() => button.onPress?.());
};

/** The one line the add sent. */
const sentLine = (server: EdgeServer) => {
  const [vars] = server.requestsFor(AddItemToShoppingListDocument);
  const input = vars && isRecord(vars.input) ? vars.input : {};
  const [line] = Array.isArray(input.items) ? input.items : [];
  return isRecord(line) ? line : {};
};

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('deleting the stack', () => {
  it('asks first, naming the stack, and deletes nothing until confirmed', () => {
    const { result, server } = renderActions();

    act(() => result.current.actions.handleDelete());

    expect(lastAlert()).toMatchObject({
      title: t('labels.deleteNamed', { name: 'Milk' }),
      body: t('deleteItem.takes'),
    });
    expect(server.requestsFor(DeletePantryItemDocument)).toEqual([]);
  });

  it('names the other brands that go with a finished food', () => {
    const brand = (id: string, name: string) =>
      aPantryItem({ id, name, quantity: 0, foodId: 'food-milk' });
    const names = ['Milk', 'Oatly', 'Milk', 'Alpro', 'Rude', 'Minor'];
    const { result } = renderActions(
      {},
      {
        seed: [
          aPantry({
            id: 'pantry-1',
            items: names.map((name, at) => brand(`item-${at + 1}`, name)),
          }),
        ],
      },
    );

    act(() => result.current.actions.handleDelete());

    expect(lastAlert().body).toBe(
      t('deleteItem.takesOthers', { names: 'Oatly, Alpro, Rude +1' }),
    );
  });

  // A deep link or a notification can open a stack outside the selected pantry.
  it('takes the stack alone away, whichever pantry is selected, before the server answers', async () => {
    const { result, server } = renderActions({
      selectedPantryId: 'pantry-other',
    });

    act(() => result.current.actions.handleDelete());
    confirm();
    await server.receives(DeletePantryItemDocument);

    expect(server.requestsFor(DeletePantryItemDocument)).toEqual([
      { input: { id: 'item-1' } },
    ]);
    expect(result.current.milk).toBeNull();
    expect(result.current.jam).not.toBeNull();
  });

  it('deletes with no pantry selected, from the stack’s own, saying what went', async () => {
    const { result, server } = renderActions(
      { selectedPantryId: null },
      {
        server: new EdgeServer().answers(DeletePantryItemDocument, {
          deletePantryItem: {
            __typename: 'DeletePantryItemPayload',
            pantryItem: { id: 'item-1' },
          },
        }),
      },
    );

    const said = nextSaid();
    act(() => result.current.actions.handleDelete());
    confirm();
    await act(() => said);

    expect(server.requestsFor(DeletePantryItemDocument)).toEqual([
      { input: { id: 'item-1' } },
    ]);
    expect(result.current.milk).toBeNull();
    expect(saidRecorded()).toEqual([
      'Deleted Milk | With its place, minimum and history',
    ]);
  });

  it('does not pretend to delete when no pantry can be found at all', () => {
    const { result, server } = renderActions({
      selectedPantryId: null,
      item: { ...milk, pantryId: null },
    });

    act(() => result.current.actions.handleDelete());
    confirm();

    expect(lastAlert().title).toBe(t('labels.error'));
    expect(server.requestsFor(DeletePantryItemDocument)).toEqual([]);
  });

  it('takes the stack as gone, with no error, when another member deleted it first', async () => {
    const { result, server } = renderActions(
      {},
      {
        server: new EdgeServer().answers(DeletePantryItemDocument, {
          deletePantryItem: {
            __typename: 'DeletePantryItemPayload',
            converged: true,
            pantryItem: null,
          },
        }),
      },
    );

    act(() => result.current.actions.handleDelete());
    confirm();
    await server.answered(DeletePantryItemDocument);

    expect(result.current.milk).toBeNull();
    expect(lastAlert().title).toBe(t('labels.deleteNamed', { name: 'Milk' }));
  });

  it('says so, and puts the stack back, when the server refuses', async () => {
    const { result, server } = renderActions(
      {},
      {
        server: new EdgeServer().answers(DeletePantryItemDocument, {
          deletePantryItem: {
            __typename: 'ForbiddenError',
            code: 'FORBIDDEN',
            message: 'Not yours',
          },
        }),
      },
    );

    act(() => result.current.actions.handleDelete());
    confirm();
    await server.answered(DeletePantryItemDocument);

    expect(lastAlert().title).toBe(t('labels.error'));
    expect(result.current.milk).not.toBeNull();
    expect(saidRecorded()).toEqual([]);
  });
});

describe('adding it to the shopping list', () => {
  const adding = () =>
    new EdgeServer().answers(AddItemToShoppingListDocument, {
      addItemsToShoppingList: {
        __typename: 'AddItemsToShoppingListPayload',
        results: [{ index: 0, didSucceed: true, failure: null }],
      },
    });

  it('asks for a list when none is chosen', async () => {
    const { result } = renderActions({ selectedShoppingListId: null });

    await act(() => result.current.actions.handleAddToShoppingList());

    expect(needsList).toHaveBeenCalledTimes(1);
  });

  it('adds its catalog item to the chosen list, up to its restock level', async () => {
    const { result, server } = renderActions(
      { item: { ...milk, restockQuantity: 5 } },
      { server: adding() },
    );

    await act(() => result.current.actions.handleAddToShoppingList());

    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([
      {
        input: {
          shoppingListId: 'list-1',
          items: [
            {
              // Client-minted, so a queued create replays as itself.
              id: expect.any(String),
              item: { itemId: 'catalog-1' },
              quantity: { value: 2, unit: { id: 'unit-1' } },
            },
          ],
        },
      },
    ]);
    expect(result.current.actions.addToListStatus).toBe('success');
  });

  it('adds it once however often it is tapped while adding, naming the new line’s unit', async () => {
    const { result, server } = renderActions();

    act(() => {
      void result.current.actions.handleAddToShoppingList();
    });
    await server.receives(AddItemToShoppingListDocument);
    await act(() => result.current.actions.handleAddToShoppingList());

    expect(server.requestsFor(AddItemToShoppingListDocument)).toHaveLength(1);
    const line = result.current.toBuy.find(
      ({ id }) => id === sentLine(server).id,
    );
    expect(line?.unitLabel).toBe('c');
  });

  it('says so, and marks the add failed, when the list refuses it', async () => {
    const { result } = renderActions(
      {},
      {
        server: new EdgeServer().answers(AddItemToShoppingListDocument, {
          addItemsToShoppingList: {
            __typename: 'ForbiddenError',
            code: 'FORBIDDEN',
            message: 'Not yours',
          },
        }),
      },
    );

    await act(() => result.current.actions.handleAddToShoppingList());

    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(result.current.actions.addToListStatus).toBe('error');
  });

  it('shows each outcome for three seconds from when it lands, then can add again', async () => {
    jest.useFakeTimers();
    const server = new EdgeServer().answers(AddItemToShoppingListDocument, {
      addItemsToShoppingList: {
        __typename: 'ForbiddenError',
        code: 'FORBIDDEN',
        message: 'Not yours',
      },
    });
    const { result } = renderActions({}, { server });
    const status = () => result.current.actions.addToListStatus;
    const add = async () => {
      act(() => {
        void result.current.actions.handleAddToShoppingList();
      });
      await act(() => jest.advanceTimersByTimeAsync(0));
    };

    await add();
    expect(status()).toBe('error');

    await act(() => jest.advanceTimersByTimeAsync(2000));
    server.answers(AddItemToShoppingListDocument, {
      addItemsToShoppingList: {
        __typename: 'AddItemsToShoppingListPayload',
        results: [{ index: 0, didSucceed: true, failure: null }],
      },
    });
    await add();
    await act(() => jest.advanceTimersByTimeAsync(2999));
    expect(status()).toBe('success');

    await act(() => jest.advanceTimersByTimeAsync(1));
    expect(status()).toBe('idle');
  });

  it('keeps a queued add without an alert', async () => {
    const { result } = renderActions(
      {},
      {
        server: new EdgeServer().answers(AddItemToShoppingListDocument, {
          addItemsToShoppingList: null,
        }),
      },
    );

    await act(() => result.current.actions.handleAddToShoppingList());

    expect(alertService.alert).not.toHaveBeenCalled();
    expect(result.current.actions.addToListStatus).toBe('success');
  });
});

describe('discarding what expired', () => {
  it.each([
    { held: 'in batches', activeBatchCount: 2 },
    { held: 'whole', activeBatchCount: 0 },
  ])('asks before discarding a stack held $held', ({ activeBatchCount }) => {
    const { result } = renderActions({ item: { ...milk, activeBatchCount } });

    act(() => result.current.actions.handleDiscardExpired());

    expect(lastAlert().title).toBe(t('pantryItemDetail.throwOutExpiredTitle'));
  });

  // A passed long-life estimate reads "Due a check", never expired.
  it.each([
    {
      held: 'in batches',
      activeBatchCount: 2,
      body: () => t('pantryItemDetail.throwOutPassedBody'),
    },
    {
      held: 'whole',
      activeBatchCount: 0,
      body: () =>
        t('pantryItemDetail.throwOutPassedAmount', {
          quantity: '3',
          unit: 'c',
        }),
    },
  ])(
    'asks to discard a stack held $held that is due a check as past its date, never expired',
    ({ activeBatchCount, body }) => {
      const { result } = renderActions({
        item: {
          ...milk,
          activeBatchCount,
          expiresOn: addDaysToKey(todayKey(), -10),
          expiryKind: 'LONG_LIFE_ESTIMATE',
        },
      });

      act(() => result.current.actions.handleDiscardExpired());

      expect(lastAlert()).toMatchObject({
        title: t('pantryItemDetail.throwOutPassedTitle'),
        body: body(),
      });
    },
  );

  it.each([
    {
      unit: 'a fraction',
      isDisplayedAsFraction: true,
      quantity: 1.25,
      read: '1 1/4 c',
    },
    {
      unit: 'decimals',
      isDisplayedAsFraction: false,
      quantity: 1.3333334,
      read: '1.333 c',
    },
  ])(
    'names what is left in a unit read in $unit',
    ({ isDisplayedAsFraction, quantity, read }) => {
      const { result } = renderActions({
        item: {
          ...milk,
          quantity,
          unit: { ...milk.unit, isDisplayedAsFraction },
        },
      });

      act(() => result.current.actions.handleDiscardExpired());

      expect(lastAlert().body).toContain(read);
    },
  );

  it.each([
    {
      held: 'in batches',
      batches: [
        aPantryItemBatch({
          id: 'old',
          expiresOn: addDaysToKey(todayKey(), -1),
        }),
        aPantryItemBatch({
          id: 'fresh',
          expiresOn: addDaysToKey(todayKey(), 7),
        }),
      ],
      says: 'Milk: 1 pc | Threw out what had expired',
    },
    {
      held: 'whole',
      batches: [],
      says: 'Milk: none left | Threw out what had expired · Now under Out of stock',
    },
  ])(
    'discards a stack held $held once confirmed, and says so',
    async ({ batches, says }) => {
      const { result, server } = renderActions(
        { item: { ...milk, activeBatchCount: batches.length } },
        {
          seed: stocked('pantry-1', {
            quantity: batches.length || 1,
            batches,
          }),
          server: new EdgeServer().answers(
            ConvertExpiredPantryItemToWasteDocument,
            {
              convertExpiredPantryItemToWaste: {
                __typename: 'ConvertExpiredPantryItemToWastePayload',
                pantryItem: {
                  id: 'item-1',
                  itemName: 'Milk',
                  quantity: { value: 1 },
                  ...holds(1, 'unit-pc'),
                },
              },
            },
          ),
        },
      );

      act(() => result.current.actions.handleDiscardExpired());
      confirm();
      await server.answered(ConvertExpiredPantryItemToWasteDocument);

      expect(
        server.requestsFor(ConvertExpiredPantryItemToWasteDocument),
      ).toEqual([
        expect.objectContaining({
          input: expect.objectContaining({ id: 'item-1' }),
        }),
      ]);
      expect(saidRecorded()).toEqual([says]);
    },
  );

  it('says the discard was not saved when the server refuses', async () => {
    const { result, server } = renderActions(
      {},
      {
        server: new EdgeServer().answers(
          ConvertExpiredPantryItemToWasteDocument,
          {
            convertExpiredPantryItemToWaste: {
              __typename: 'ForbiddenError',
              code: 'FORBIDDEN',
              message: 'Not yours',
            },
          },
        ),
      },
    );

    act(() => result.current.actions.handleDiscardExpired());
    confirm();
    await server.answered(ConvertExpiredPantryItemToWasteDocument);

    expect(lastAlert()).toMatchObject({
      title: t('labels.error'),
      body: translateIn('common')('errors.codes.forbidden'),
    });
  });
});

it('corrects no package size when no batch is being corrected', async () => {
  const { result, server } = renderActions();

  let refusal: string | null | undefined;
  await act(async () => {
    refusal = await result.current.actions.handleCorrectPackageSize({
      amount: 22,
      unitId: 'unit-oz',
      unitType: 'WEIGHT',
      reason: 'Label misread',
    });
  });

  expect(refusal).toBeNull();
  expect(server.requestsFor(CorrectPantryItemPackageSizeDocument)).toEqual([]);
});
