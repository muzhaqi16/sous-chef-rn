import { ApolloClient } from '@apollo/client';
import { act } from '@testing-library/react-native';
import { feedEngine } from '#apollo/feed/feedEngine';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import {
  aListLine,
  aShoppingList,
  type ShoppingListLineSeed,
  type ShoppingListSeed,
} from '#/test-utils/builders/shoppingList';
import {
  AddItemToShoppingListDocument,
  BulkRemoveItemsFromShoppingListDocument,
  BulkUpdateShoppingListItemNotesDocument,
  CorrectPurchasedItemsStoreDocument,
  RemoveItemFromShoppingListDocument,
  UpdateShoppingListDocument,
  UpdateShoppingListItemDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { ListSavingsDocument } from '#features/shoppingList/hooks/useListSavings.generated';
import { useAddShoppingItem } from '#features/shoppingList/hooks/mutations/useAddShoppingItem';
import { queueManager } from '#apollo/offlineQueue/queueManager';
import { useStore } from '#store';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { aUsualStore, type UsualStoreSeed } from '#/test-utils/builders/store';
import { clockAt } from '#/test-utils/clockAt';
import { startTrip } from '#features/shoppingList/store/tripStore';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { isRecord } from '#utils/isRecord';
import { useListCostToGo } from '#features/shoppingList/hooks/useListCostToGo';
import { usePaginatedShoppingItems } from '#features/shoppingList/hooks/usePaginatedShoppingItems';
import { ErrorCode, SyncScopeKind } from '#graphql/generated/schemaTypes';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { DEFAULT_CURRENCY } from '#entities/currency/domain/currency';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { theKitchenUnits, unitIdOf } from '#/test-utils/builders/reference';
import { heldList } from '#/test-utils/fixtures/shoppingListFixtures';
import { money } from '#/test-utils/fixtures/money';
import {
  useEditLineFields,
  useEditList,
  useEditListLine,
  usePurchaseListLine,
  useRemoveListLines,
  useRewriteLineNotes,
} from '../listWrites';
import { useRowList } from '../useRowListReads';

const t = translateIn('shoppingList');

type Write = ReturnType<typeof usePurchaseListLine>;

/** Milk on a list priced in euros, as the server holds it at version 3. */
const milk = (line: Omit<ShoppingListLineSeed, 'id'> = {}) =>
  aShoppingList({
    id: 'list-1',
    currency: 'EUR',
    lines: [aListLine({ id: 'line-1', name: 'Milk', version: 3, ...line })],
  });

/** The list's two tabs as its screen shows them, and the purchase writes. */
function onList(server: EdgeServer, seed: readonly Seed[] = [milk()]) {
  return renderHookOnDevice(
    () => {
      const { state } = usePaginatedShoppingItems({ listId: 'list-1' });
      return {
        toBuy: state.unpurchased.items.map(line => line.id),
        bought: state.purchased.items,
        write: usePurchaseListLine(),
      };
    },
    { seed, link: server.link },
  ).result;
}

const sent = (server: EdgeServer) =>
  server.requestsFor(UpdateShoppingListItemDocument).map(({ input }) => input);

const queuing = () =>
  new EdgeServer().answers(UpdateShoppingListItemDocument, {
    updateShoppingListItem: null,
  });

/** A purchase the line cannot be recorded against: it has no name. */
const refusing = () =>
  new EdgeServer().answers(UpdateShoppingListItemDocument, {
    updateShoppingListItem: {
      __typename: 'ValidationError',
      code: 'VALIDATION_FAILED',
      message: 'This item has no name to record a purchase against.',
      issues: [{ path: 'itemName' }],
    },
  });

beforeEach(() => {
  jest.clearAllMocks();
});

describe('a tick', () => {
  it('moves the line to the bought at once, sending the flag alone at the version held as it sends', async () => {
    const server = new EdgeServer();
    const list = onList(server);
    act(() => {
      seedDevice(milk({ version: 5 }));
    });

    act(() => {
      void list.current.write.toggleBought('line-1');
    });
    await server.receives(UpdateShoppingListItemDocument);

    expect(sent(server)).toEqual([
      {
        id: 'line-1',
        version: 5,
        purchaseTracking: { isPurchased: true },
      },
    ]);
    expect(list.current.toBuy).toEqual([]);
    expect(list.current.bought.map(line => line.id)).toEqual(['line-1']);
  });

  // The server refuses amounts beside an un-tick.
  it('puts a bought line back to buy with the flag alone', async () => {
    const server = new EdgeServer();
    const list = onList(server, [milk({ bought: true })]);

    act(() => {
      void list.current.write.toggleBought('line-1');
    });
    await server.receives(UpdateShoppingListItemDocument);

    expect(sent(server)).toEqual([
      expect.objectContaining({ purchaseTracking: { isPurchased: false } }),
    ]);
    expect(list.current.toBuy).toEqual(['line-1']);
  });

  it('keeps a queued tick, and says it stands', async () => {
    const list = onList(queuing());

    let stands: boolean | undefined;
    await act(async () => {
      stands = await list.current.write.toggleBought('line-1');
    });

    expect(stands).toBe(true);
    expect(list.current.bought.map(line => line.id)).toEqual(['line-1']);
  });

  it('drops a refused tick, saying why on the field it names', async () => {
    const list = onList(refusing());

    let stands: boolean | undefined;
    await act(async () => {
      stands = await list.current.write.toggleBought('line-1');
    });

    expect(stands).toBe(false);
    expect(list.current.toBuy).toEqual(['line-1']);
    expect(alertService.alert).toHaveBeenCalledWith(
      expect.anything(),
      t('errors.field.itemName'),
    );
  });
});

describe('the store a line is bought at', () => {
  const ALDI = { id: 's-aldi', name: 'ALDI' };
  const GIANT_EAGLE = { id: 's-ge', name: 'Giant Eagle' };
  const HOME = { id: 'home-1', name: 'Family' };
  const LAST_WEEK = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const amounts = { purchasedQuantity: 1, purchasedPrice: null };

  interface Shop {
    pricesOn?: boolean;
    /** The store the list is kept for; unstated, none. */
    keptFor?: typeof ALDI;
    /** The usual store the household was last at. */
    lastAt?: UsualStoreSeed;
    /** The store the milk is already bought at. */
    milkFrom?: typeof ALDI;
  }

  /** A household's list of milk and bread, as its shopper's device holds it. */
  const shop = ({ pricesOn = false, keptFor, lastAt, milkFrom }: Shop = {}) => [
    anAccount({ id: 'user-1', pricesOn }),
    aHome(HOME),
    ...(lastAt
      ? [aUsualStore({ lastUsedAt: LAST_WEEK.toISOString(), ...lastAt })]
      : []),
    aShoppingList({
      id: 'list-1',
      home: HOME,
      store: keptFor,
      lines: [
        aListLine({
          id: 'line-1',
          name: 'Milk',
          version: 3,
          ...(milkFrom && { purchase: { at: milkFrom } }),
        }),
        aListLine({ id: 'line-2', name: 'Bread', version: 1 }),
      ],
    }),
  ];

  const storesSent = (server: EdgeServer) =>
    server
      .requestsFor(UpdateShoppingListItemDocument)
      .map(({ input }) =>
        isRecord(input) && isRecord(input.purchaseTracking)
          ? input.purchaseTracking.storeId
          : 'no purchase',
      );

  beforeEach(() => {
    resetSessionScopedStores();
  });

  it.each<[string, Shop, typeof ALDI | null]>([
    ["the list's store", { keptFor: ALDI }, ALDI],
    ['none where none is known', {}, null],
    [
      'the usual store used last, with prices on',
      { pricesOn: true, lastAt: { store: GIANT_EAGLE } },
      GIANT_EAGLE,
    ],
    ['none, with prices off', { lastAt: { store: GIANT_EAGLE } }, null],
    [
      'none where only a whole chain is known',
      { pricesOn: true, lastAt: { chain: { id: 'c-aldi', name: 'ALDI' } } },
      null,
    ],
  ])('is %s', async (_, seeded, store) => {
    const server = queuing();
    const list = onList(server, shop(seeded));

    await act(() => list.current.write.toggleBought('line-1'));

    expect(storesSent(server)).toEqual([store?.id]);
    expect(list.current.bought[0]?.purchaseInfo).toMatchObject({
      store: store && { name: store.name },
      purchasedBy: { id: 'user-1' },
    });
    // Assumed for the tick, never saved as the list's.
    expect(heldList('list-1')?.targetStore?.id).toBe(seeded.keptFor?.id);
  });

  it("is the trip's over the list's, on that list, until 3 hours after its last tick", async () => {
    const HOUR = 60 * 60 * 1000;
    const start = Date.now();
    clockAt(new Date(start));
    const server = queuing();
    const list = onList(server, shop({ keptFor: ALDI }));
    const tickAndBack = async (at: number) => {
      jest.setSystemTime(start + at);
      await act(() => list.current.write.toggleBought('line-1'));
      await act(() => list.current.write.toggleBought('line-1'));
    };

    startTrip('list-2', { id: 's-kroger', name: 'Kroger' });
    startTrip('list-1', GIANT_EAGLE);
    await tickAndBack(2 * HOUR);
    await tickAndBack(4.9 * HOUR);
    await tickAndBack(8 * HOUR);
    jest.useRealTimers();

    // An un-tick states none: the flag alone.
    expect(storesSent(server)).toEqual([
      GIANT_EAGLE.id,
      undefined,
      GIANT_EAGLE.id,
      undefined,
      ALDI.id,
      undefined,
    ]);
    expect(list.current.bought).toEqual([]);
  });

  it('stays the one it was bought at when the list is kept for another before the tick is sent', async () => {
    const server = queuing();
    const { result } = renderHookOnDevice(() => usePurchaseListLine(), {
      seed: shop({ keptFor: ALDI }),
      link: server.link,
      realLinks: true,
    });
    act(() => {
      useStore.setState({ isOnline: false, apiReachable: null });
    });
    await act(() => result.current.toggleBought('line-1'));

    act(() => {
      seedDevice(
        aShoppingList({
          id: 'list-1',
          home: HOME,
          version: 9,
          store: { id: 's-kroger', name: 'Kroger' },
        }),
      );
      useStore.setState({ isOnline: true, apiReachable: true });
      void queueManager.processQueue();
    });
    await server.receives(UpdateShoppingListItemDocument);

    expect(storesSent(server)).toEqual([ALDI.id]);
  });

  it("is the one picked for it alone, the next line's the trip's", async () => {
    const server = queuing();
    const list = onList(server, shop({ keptFor: ALDI }));

    await act(() =>
      list.current.write.recordPurchase('line-1', {
        ...amounts,
        picked: GIANT_EAGLE,
      }),
    );
    await act(() => list.current.write.toggleBought('line-2'));

    expect(storesSent(server)).toEqual([GIANT_EAGLE.id, ALDI.id]);
  });

  // The server reads a tick's store only as the line becomes bought.
  it.each([
    { answer: 'taken', didSucceed: true, recorded: 1 },
    { answer: 'refused', didSucceed: false, recorded: 0 },
  ])(
    'is corrected before the amounts of a line already bought are recorded, which follow once it is $answer: $recorded',
    async ({ didSucceed, recorded }) => {
      const server = queuing().answers(CorrectPurchasedItemsStoreDocument, {
        correctPurchasedItemsStore: {
          __typename: 'CorrectPurchasedItemsStorePayload',
          converged: false,
          results: [
            {
              shoppingListItemId: 'line-1',
              didSucceed,
              failure: didSucceed
                ? null
                : { code: ErrorCode.Forbidden, message: 'Not yours' },
            },
          ],
        },
      });
      const list = onList(server, shop({ milkFrom: ALDI }));

      let stands: boolean | undefined;
      await act(async () => {
        stands = await list.current.write.recordPurchase('line-1', {
          ...amounts,
          picked: GIANT_EAGLE,
        });
      });

      expect(stands).toBe(didSucceed);
      expect(
        server.requestsFor(CorrectPurchasedItemsStoreDocument),
      ).toMatchObject([
        { input: { ids: ['line-1'], storeId: GIANT_EAGLE.id } },
      ]);
      expect(sent(server)).toHaveLength(recorded);
      expect(list.current.bought[0]?.purchaseInfo?.store?.name).toBe(
        didSucceed ? 'Giant Eagle' : 'ALDI',
      );
    },
  );
});

describe("a line's quantity changed alone", () => {
  it('is sent in the unit the line holds: 2 cans made 4 sends 4 cans', async () => {
    const server = queuing();
    const { result } = renderHookOnDevice(() => useEditListLine(), {
      seed: [milk({ quantity: 2, unit: 'can' })],
      link: server.link,
    });

    act(() => {
      void result.current.setQuantity('line-1', '4', null);
    });
    await server.receives(UpdateShoppingListItemDocument);

    expect(sent(server)).toEqual([
      {
        id: 'line-1',
        version: 3,
        quantity: { value: '4', unit: { id: unitIdOf('can') } },
      },
    ]);
  });
});

describe("store mode's mark", () => {
  it('puts an open line in the cart, naming the product bought', async () => {
    const server = new EdgeServer();
    const list = onList(server);

    act(() => {
      void list.current.write.markBought('line-1', { variationId: 'var-1' });
    });
    await server.receives(UpdateShoppingListItemDocument);

    expect(sent(server)).toEqual([
      expect.objectContaining({
        purchaseTracking: {
          isPurchased: true,
          purchasedItem: { variationId: 'var-1' },
        },
      }),
    ]);
    expect(list.current.bought.map(line => line.id)).toEqual(['line-1']);
  });

  // Another member may have ticked it: a mark never takes it back out.
  it('keeps a line already in the cart there, however often it is sent', async () => {
    const server = queuing();
    const list = onList(server, [milk({ bought: true })]);

    await act(async () => {
      await list.current.write.markBought('line-1');
    });
    await act(async () => {
      await list.current.write.markBought('line-1');
    });

    expect(sent(server)).toEqual([
      expect.objectContaining({ purchaseTracking: { isPurchased: true } }),
      expect.objectContaining({ purchaseTracking: { isPurchased: true } }),
    ]);
    expect(list.current.bought.map(line => line.id)).toEqual(['line-1']);
    expect(list.current.toBuy).toEqual([]);
  });
});

describe("a line's amount put in another unit", () => {
  const eur = (amount: number) => ({ amount, currencyCode: 'EUR' });

  /**
   * The line's edits over `line`, in its row and in its form, beside the line
   * as its list shows it and what the list has left to spend.
   */
  const editing = (
    server: EdgeServer,
    line: Omit<ShoppingListLineSeed, 'id'>,
    { withoutAnAccount = false } = {},
  ) =>
    renderHookOnDevice(
      () => {
        const { state } = usePaginatedShoppingItems({ listId: 'list-1' });
        const [shown] = state.unpurchased.items;
        const saveForm = useEditLineFields();
        return {
          shown,
          toGo: useListCostToGo('list-1')?.total,
          ...useEditListLine(),
          saveForm: (edit: Parameters<typeof saveForm>[1]) =>
            saveForm('line-1', edit, { brand: '', store: '' }, jest.fn()),
        };
      },
      {
        seed: [
          theKitchenUnits(),
          milk(line),
          ...(withoutAnAccount ? [aDeviceProfile()] : []),
        ],
        link: server.link,
        realLinks: withoutAnAccount,
      },
    ).result;

  const CHEESE = { quantity: 500, unit: 'g', estimate: eur(0.02) };

  it('shows at once with its price for one of the new unit', async () => {
    const list = editing(queuing(), CHEESE);

    await act(() => list.current.setQuantity('line-1', '1.5', unitIdOf('kg')));

    expect(list.current.shown).toMatchObject({
      quantity: 1.5,
      unitLabel: 'kg',
      priceEstimate: { estimated: eur(20) },
    });
  });

  it('waits for the answer where its price does not convert', async () => {
    const server = queuing();
    const list = editing(server, CHEESE);

    await act(() => list.current.setQuantity('line-1', '2', unitIdOf('cup')));

    expect(sent(server)).toEqual([
      expect.objectContaining({
        quantity: { value: '2', unit: { id: unitIdOf('cup') } },
      }),
    ]);
    expect(list.current.shown).toMatchObject({
      quantity: 500,
      priceEstimate: { estimated: eur(0.02) },
    });
  });

  it("waits in the edit form while the line's other fields show, and shows at once with a new price", async () => {
    const list = editing(queuing(), { ...CHEESE, unitName: 'g' });
    const CUPS = {
      quantity: '3',
      unit: { id: unitIdOf('cup') },
      unitLabel: 'cup',
    };

    await act(() => list.current.saveForm({ ...CUPS, itemName: 'Gouda' }));

    expect(list.current.shown).toMatchObject({
      itemName: 'Gouda',
      quantity: 500,
      unitLabel: 'g',
      priceEstimate: { estimated: eur(0.02) },
    });
    expect(list.current.toGo).toEqual(eur(10));

    await act(() =>
      list.current.saveForm({ ...CUPS, pricing: { estimatedPrice: eur(1) } }),
    );

    expect(list.current.shown).toMatchObject({
      quantity: 3,
      unitLabel: 'cup',
      priceEstimate: { estimated: eur(1) },
    });
    expect(list.current.toGo).toEqual(eur(3));
  });

  it('is refused there without an account, saying why', async () => {
    const server = new EdgeServer();
    const list = editing(server, CHEESE, { withoutAnAccount: true });

    let stands: boolean | undefined;
    await act(async () => {
      stands = await list.current.setQuantity('line-1', '2', unitIdOf('cup'));
    });

    expect(stands).toBe(false);
    expect(list.current.shown).toMatchObject({ quantity: 500 });
    expect(alertService.alert).toHaveBeenCalledWith(
      expect.anything(),
      t('errors.unitNotConvertible'),
    );
  });
});

describe('a recorded purchase', () => {
  // Milk by the gallon: what was bought, and its price, are in the line's unit.
  const GALLON = { id: unitIdOf('gal') };
  const byTheGallon = () => [milk({ quantity: 1, unit: 'gal' })];

  it.each([
    ['an amount', { quantity: 1 }],
    [
      'only a price',
      { quantity: null, estimate: { amount: 4, currencyCode: 'EUR' } },
    ],
  ])(
    "of a line holding %s sends the amounts and the product, priced in the list's currency, showing the line bought while it is sent",
    async (_, holds) => {
      const server = new EdgeServer();
      const list = onList(server, [milk({ unit: 'gal', ...holds })]);

      act(() => {
        void list.current.write.recordPurchase(
          'line-1',
          { purchasedQuantity: 2, purchasedPrice: 4.5 },
          { variationId: 'var-1' },
        );
      });
      await server.receives(UpdateShoppingListItemDocument);

      expect(sent(server)).toEqual([
        {
          id: 'line-1',
          version: 3,
          purchaseTracking: {
            isPurchased: true,
            purchasedQuantity: { value: 2, unit: GALLON },
            unitPrice: {
              money: { amount: '4.5', currencyCode: 'EUR' },
              per: { value: 1, unit: GALLON },
            },
            purchasedItem: { variationId: 'var-1' },
          },
        },
      ]);
      expect(list.current.bought).toMatchObject([
        {
          id: 'line-1',
          purchaseInfo: {
            purchasedQuantity: 2,
            purchasedPrice: { amount: 4.5, currencyCode: 'EUR' },
          },
        },
      ]);
    },
  );

  it('puts a list priced in no currency yet in the price paid’s', async () => {
    const server = queuing();
    const list = onList(server, [
      aShoppingList({ id: 'list-1', lines: [aListLine({ id: 'line-1' })] }),
    ]);

    await act(() =>
      list.current.write.recordPurchase('line-1', {
        purchasedQuantity: 1,
        purchasedPrice: 4.5,
      }),
    );

    expect(heldList('list-1')?.currencyCode).toBe(DEFAULT_CURRENCY);
  });

  it('shows the amounts the server recorded, and says it stands', async () => {
    const server = new EdgeServer().answers(UpdateShoppingListItemDocument, {
      updateShoppingListItem: {
        __typename: 'UpdateShoppingListItemPayload',
        shoppingListItem: {
          id: 'line-1',
          version: 4,
          shoppingList: { id: 'list-1' },
          purchaseInfo: {
            isPurchased: true,
            movedToPantryAt: null,
            purchasedQuantity: { value: 2, unitId: GALLON.id },
            unitPrice: {
              money: money(4.5, 'EUR'),
              per: { value: 1, unitId: GALLON.id },
            },
          },
          unitLabel: null,
        },
        shoppingList: { id: 'list-1' },
      },
    });
    const list = onList(server, byTheGallon());

    let stands: boolean | undefined;
    await act(async () => {
      stands = await list.current.write.recordPurchase('line-1', {
        purchasedQuantity: 2,
        purchasedPrice: 4.5,
      });
    });

    expect(stands).toBe(true);
    expect(list.current.bought[0]?.purchaseInfo).toMatchObject({
      purchasedQuantity: 2,
      purchasedPrice: { amount: 4.5 },
    });
  });

  it('is in the unit the server picks for a line added with no amount, bought before the add is sent', async () => {
    // The server's add default counts milk by the gallon.
    const server = new EdgeServer()
      .answersFrom(AddItemToShoppingListDocument, ({ input }) => {
        const [line] =
          isRecord(input) && Array.isArray(input.items) ? input.items : [];
        return {
          addItemsToShoppingList: {
            __typename: 'AddItemsToShoppingListPayload',
            results: [
              {
                didSucceed: true,
                item: {
                  __typename: 'ShoppingListItem',
                  id: isRecord(line) ? String(line.id) : '',
                  version: 1,
                  shoppingList: { __typename: 'ShoppingList', id: 'list-1' },
                  quantity: { value: 1, unitId: GALLON.id, unit: GALLON },
                  purchaseInfo: { isPurchased: false, movedToPantryAt: null },
                },
              },
            ],
          },
        };
      })
      .answersFrom(UpdateShoppingListItemDocument, ({ input }) => ({
        updateShoppingListItem: {
          __typename: 'UpdateShoppingListItemPayload',
          shoppingListItem: {
            __typename: 'ShoppingListItem',
            id: isRecord(input) ? String(input.id) : '',
            version: 2,
            shoppingList: { __typename: 'ShoppingList', id: 'list-1' },
            purchaseInfo: { isPurchased: true, movedToPantryAt: null },
          },
          shoppingList: { id: 'list-1' },
        },
      }));
    const { result } = renderHookOnDevice(
      () => ({
        add: useAddShoppingItem({ listId: 'list-1' }),
        toBuy: usePaginatedShoppingItems({ listId: 'list-1' }).state.unpurchased
          .items,
        write: usePurchaseListLine(),
      }),
      {
        seed: [
          anAccount({ id: 'user-1' }),
          aShoppingList({ id: 'list-1', currency: 'EUR' }),
        ],
        link: server.link,
        realLinks: true,
      },
    );
    act(() => {
      useStore.setState({ isOnline: false, apiReachable: null });
    });

    await act(async () => {
      await result.current.add.addItem({ itemName: 'Milk' });
    });
    const [added] = result.current.toBuy;
    await act(async () => {
      await result.current.write.recordPurchase(String(added?.id), {
        purchasedQuantity: 2,
        purchasedPrice: 4.5,
      });
    });
    act(() => {
      useStore.setState({ isOnline: true, apiReachable: true });
      void queueManager.processQueue();
    });
    await server.receives(UpdateShoppingListItemDocument);

    // A replay names the unit by its symbol, as it captured none for it.
    const gallons = { symbol: 'gal' };
    expect(sent(server)).toEqual([
      expect.objectContaining({
        purchaseTracking: {
          isPurchased: true,
          purchasedQuantity: { value: 2, unit: gallons },
          unitPrice: {
            money: { amount: '4.5', currencyCode: 'EUR' },
            per: { value: 1, unit: gallons },
          },
        },
      }),
    ]);
  });

  it('sends no price when none was paid, and drops a refused record, saying why', async () => {
    const server = refusing();
    const list = onList(server, byTheGallon());

    let stands: boolean | undefined;
    await act(async () => {
      stands = await list.current.write.recordPurchase('line-1', {
        purchasedQuantity: 2,
        purchasedPrice: null,
      });
    });

    expect(stands).toBe(false);
    expect(sent(server)).toEqual([
      expect.objectContaining({
        purchaseTracking: {
          isPurchased: true,
          purchasedQuantity: { value: 2, unit: GALLON },
        },
      }),
    ]);
    expect(list.current.toBuy).toEqual(['line-1']);
    expect(alertService.alert).toHaveBeenCalledWith(
      expect.anything(),
      t('errors.field.itemName'),
    );
  });
});

describe('a line the device does not hold', () => {
  it.each([
    ['a tick', (write: Write) => write.toggleBought('line-1')],
    [
      'a record',
      (write: Write) =>
        write.recordPurchase('line-1', {
          purchasedQuantity: 1,
          purchasedPrice: 3,
        }),
    ],
  ])('says so for %s, sending nothing', async (_, change) => {
    const server = new EdgeServer();
    const list = onList(server, []);

    let stands: boolean | undefined;
    await act(async () => {
      stands = await change(list.current.write);
    });

    expect(stands).toBe(false);
    expect(sent(server)).toEqual([]);
    expect(alertService.alert).toHaveBeenCalledWith(
      t('labels.error'),
      t('errors.updateItemFailed'),
    );
  });
});

type Edit = ReturnType<typeof useEditList>;
type Shown = ReturnType<typeof useRowList>['list'];

/** Groceries, as the server holds the list at version 1. */
const groceries = (list: Omit<ShoppingListSeed, 'id'> = {}) =>
  aShoppingList({ id: 'list-1', name: 'Groceries', version: 1, ...list });

/** The list as the device shows it, and its settings writes. */
function onSettings(server: EdgeServer, seed: readonly Seed[] = [groceries()]) {
  return renderHookOnDevice(
    () => ({ list: useRowList('list-1').list, edit: useEditList() }),
    { seed, link: server.link },
  ).result;
}

const listSent = (server: EdgeServer) =>
  server.requestsFor(UpdateShoppingListDocument).map(({ input }) => input);

const listQueuing = () =>
  new EdgeServer().answers(UpdateShoppingListDocument, {
    updateShoppingList: null,
  });

const listApplying = () =>
  new EdgeServer().answers(UpdateShoppingListDocument, {
    updateShoppingList: {
      __typename: 'UpdateShoppingListPayload',
      shoppingList: { id: 'list-1', name: 'Weekly Run', version: 2 },
    },
  });

const listRefusing = () =>
  new EdgeServer().answers(UpdateShoppingListDocument, {
    updateShoppingList: {
      __typename: 'ValidationError',
      code: 'VALIDATION_FAILED',
      message: 'This list cannot take that.',
      issues: [{ path: 'name' }],
    },
  });

/** A change, how the list shows it, and what it shows once made. */
type ListChange = [
  string,
  (edit: Edit) => Promise<boolean>,
  (list: Shown) => unknown,
  unknown,
];

const rename: ListChange = [
  'a rename',
  edit => edit.saveDetails('list-1', { name: 'Weekly Run' }),
  list => list?.name,
  'Weekly Run',
];

const stopTrackingPrices: ListChange = [
  'price tracking',
  edit => edit.setPriceTracking('list-1', false),
  list => list?.tracksPrices,
  false,
];

describe("a list's settings", () => {
  it.each<[...ListChange, Record<string, unknown>]>([
    [...rename, { name: 'Weekly Run' }],
    [...stopTrackingPrices, { settings: { isPriceTrackingEnabled: false } }],
  ])(
    'keep %s queued, sent at the version held, and it stands',
    async (_, change, read, shown, input) => {
      const server = listQueuing();
      const settings = onSettings(server);

      let stands: boolean | undefined;
      await act(async () => {
        stands = await change(settings.current.edit);
      });

      expect(stands).toBe(true);
      expect(read(settings.current.list)).toEqual(shown);
      expect(listSent(server)).toEqual([
        { id: 'list-1', version: 1, ...input },
      ]);
    },
  );

  // Its caller says it once, in its own words.
  it.each<[...ListChange, unknown]>([
    [...rename, 'Groceries'],
    [...stopTrackingPrices, true],
  ])(
    'put %s back when refused, saying nothing itself',
    async (_, change, read, _shown, before) => {
      const settings = onSettings(listRefusing());

      let stands: boolean | undefined;
      await act(async () => {
        stands = await change(settings.current.edit);
      });

      expect(stands).toBe(false);
      expect(read(settings.current.list)).toEqual(before);
      expect(alertService.alert).not.toHaveBeenCalled();
    },
  );

  it("show the server's list once applied, and lock the next write at its version", async () => {
    const server = listApplying();
    const settings = onSettings(server);

    let stands: boolean | undefined;
    await act(async () => {
      stands = await settings.current.edit.saveDetails('list-1', {
        name: 'Weekly Run',
      });
    });
    await act(async () => {
      await settings.current.edit.setPriceTracking('list-1', false);
    });

    expect(stands).toBe(true);
    expect(settings.current.list?.name).toBe('Weekly Run');
    expect(listSent(server)).toEqual([
      expect.objectContaining({ version: 1 }),
      expect.objectContaining({ version: 2 }),
    ]);
  });

  it("price a budget on a list with no currency in the account's, sending none", async () => {
    const server = listQueuing();
    const settings = onSettings(server);

    await act(async () => {
      await settings.current.edit.setBudget('list-1', 75);
    });

    expect(settings.current.list?.budget).toMatchObject({
      amount: 75,
      currencyCode: DEFAULT_CURRENCY,
    });
    expect(listSent(server)).toEqual([
      {
        id: 'list-1',
        version: 1,
        planning: {
          budgetAmount: { amount: '75', currencyCode: DEFAULT_CURRENCY },
        },
      },
    ]);
  });

  // The trip's store is where a ticked line's price is recorded.
  it('show a picked store by name, send it as the list’s store, and clear it with null', async () => {
    const server = listQueuing();
    const settings = onSettings(server);

    await act(async () => {
      await settings.current.edit.pickStore('list-1', {
        id: 'store-1',
        name: 'Costco',
      });
    });
    expect(settings.current.list?.targetStore).toMatchObject({
      id: 'store-1',
      name: 'Costco',
    });
    await act(async () => {
      await settings.current.edit.pickStore('list-1', null);
    });

    expect(settings.current.list?.targetStore).toBeNull();
    expect(listSent(server)).toEqual([
      { id: 'list-1', version: 1, planning: { targetStoreId: 'store-1' } },
      { id: 'list-1', version: 1, planning: { targetStoreId: null } },
    ]);
  });

  // The list's store prices every line's suggestion and is what the savings
  // compare against; the feed reports only the list.
  describe("what the list's store prices", () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it.each<[string, () => EdgeServer, unknown[], unknown[]]>([
      [
        'read again once the change is applied',
        listApplying,
        [[SyncScopeKind.ShoppingList, 'list-1']],
        [[{ include: [ListSavingsDocument] }]],
      ],
      ['not asked while the change waits in the queue', listQueuing, [], []],
    ])('is %s', async (_, answering, refreshes, refetches) => {
      const refresh = jest.spyOn(feedEngine, 'refresh').mockReturnValue();
      const refetch = jest.spyOn(ApolloClient.prototype, 'refetchQueries');
      const settings = onSettings(answering());

      await act(async () => {
        await settings.current.edit.pickStore('list-1', {
          id: 'store-1',
          name: 'Costco',
        });
      });

      expect(refresh.mock.calls).toEqual(refreshes);
      expect(refetch.mock.calls).toEqual(refetches);
    });
  });

  it('send nothing for a list the device does not hold, and it does not stand', async () => {
    const server = new EdgeServer();
    const settings = onSettings(server, []);

    let stands: boolean | undefined;
    await act(async () => {
      stands = await settings.current.edit.setPriceTracking('list-1', false);
    });

    expect(stands).toBe(false);
    expect(listSent(server)).toEqual([]);
    expect(alertService.alert).not.toHaveBeenCalled();
  });
});

describe("the app's own notes on lines", () => {
  it('are rewritten at once in one request, a line changed since keeping its note without a word', async () => {
    const server = new EdgeServer().holds(
      BulkUpdateShoppingListItemNotesDocument,
    );
    const lines = renderHookOnDevice(
      () => {
        const { state } = usePaginatedShoppingItems({ listId: 'list-1' });
        return {
          notes: Object.fromEntries(
            state.unpurchased.items.map(({ id, notes }) => [id, notes]),
          ),
          rewrite: useRewriteLineNotes(),
        };
      },
      {
        seed: [
          groceries({
            lines: [
              aListLine({
                id: 'line-1',
                name: 'Milk',
                notes: 'Low',
                version: 3,
              }),
              aListLine({
                id: 'line-2',
                name: 'Eggs',
                notes: 'Low',
                version: 5,
              }),
            ],
          }),
        ],
        link: server.link,
      },
    ).result;

    act(() => {
      void lines.current.rewrite('list-1', [
        { lineId: 'line-1', note: 'None left' },
        { lineId: 'line-2', note: 'Enough' },
        { lineId: 'line-gone', note: 'Enough' },
      ]);
    });
    await server.requested(BulkUpdateShoppingListItemNotesDocument);

    expect(lines.current.notes).toEqual({
      'line-1': 'None left',
      'line-2': 'Enough',
    });
    expect(
      server.requestsFor(BulkUpdateShoppingListItemNotesDocument),
    ).toMatchObject([
      {
        input: {
          shoppingListId: 'list-1',
          lineNotes: [
            { id: 'line-1', notes: 'None left', version: 3 },
            { id: 'line-2', notes: 'Enough', version: 5 },
          ],
        },
      },
    ]);

    server.answers(BulkUpdateShoppingListItemNotesDocument, {
      bulkUpdateShoppingListItemNotes: {
        __typename: 'BulkUpdateShoppingListItemNotesPayload',
        results: [
          {
            shoppingListItemId: 'line-1',
            didSucceed: true,
            failure: null,
            shoppingListItem: {
              id: 'line-1',
              itemName: 'Milk',
              notes: 'None left',
              version: 4,
              shoppingList: { id: 'list-1' },
              purchaseInfo: { isPurchased: false },
            },
          },
          {
            shoppingListItemId: 'line-2',
            didSucceed: false,
            failure: { code: 'VERSION_CONFLICT' },
            shoppingListItem: null,
          },
        ],
        shoppingList: { id: 'list-1' },
      },
    });
    await server.release(BulkUpdateShoppingListItemNotesDocument);

    expect(lines.current.notes).toEqual({
      'line-1': 'None left',
      'line-2': 'Low',
    });
    expect(alertService.alert).not.toHaveBeenCalled();
  });
});

describe('removing lines', () => {
  /** Milk and eggs to buy, and oats bought. */
  const stocked = groceries({
    lines: [
      aListLine({ id: 'line-1', name: 'Milk' }),
      aListLine({ id: 'line-2', name: 'Eggs' }),
      aListLine({ id: 'line-9', name: 'Oats', bought: true }),
    ],
  });

  /** The lines the list shows, to buy then bought, and the removals. */
  const onLines = (server: EdgeServer, refused?: string) =>
    renderHookOnDevice(
      () => {
        const { state } = usePaginatedShoppingItems({ listId: 'list-1' });
        return {
          shown: [...state.unpurchased.items, ...state.purchased.items].map(
            line => line.id,
          ),
          write: useRemoveListLines({ refused }),
        };
      },
      { seed: [stocked], link: server.link },
    ).result;

  it('takes a line off the list at once, sending its id', async () => {
    const server = new EdgeServer();
    const lines = onLines(server);

    act(() => {
      void lines.current.write.removeLine('list-1', 'line-1');
    });
    await server.receives(RemoveItemFromShoppingListDocument);

    expect(server.requestsFor(RemoveItemFromShoppingListDocument)).toEqual([
      { input: expect.objectContaining({ id: 'line-1' }) },
    ]);
    expect(lines.current.shown).toEqual(['line-2', 'line-9']);
  });

  it.each([
    [
      'queued while the server is out of reach',
      (server: EdgeServer) =>
        server.answers(RemoveItemFromShoppingListDocument, {
          removeItemFromShoppingList: null,
        }),
    ],
    [
      'the server no longer holds',
      (server: EdgeServer) =>
        server.answers(RemoveItemFromShoppingListDocument, {
          removeItemFromShoppingList: {
            __typename: 'NotFoundError',
            code: ErrorCode.NotFound,
            message: 'Shopping list item not found',
          },
        }),
    ],
    [
      'another removal got to first',
      (server: EdgeServer) =>
        server.answers(RemoveItemFromShoppingListDocument, {
          removeItemFromShoppingList: {
            __typename: 'RemoveItemFromShoppingListPayload',
            shoppingListItem: null,
            shoppingList: null,
          },
        }),
    ],
  ])('keeps a removal %s, and says nothing', async (_, answer) => {
    const lines = onLines(answer(new EdgeServer()));

    let stands: boolean | undefined;
    await act(async () => {
      stands = await lines.current.write.removeLine('list-1', 'line-1');
    });

    expect(stands).toBe(true);
    expect(lines.current.shown).toEqual(['line-2', 'line-9']);
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('puts a refused line back, and says so once', async () => {
    const lines = onLines(
      new EdgeServer().answers(RemoveItemFromShoppingListDocument, {
        removeItemFromShoppingList: {
          __typename: 'ForbiddenError',
          code: ErrorCode.Forbidden,
          message: 'You cannot change this list',
        },
      }),
    );

    let stands: boolean | undefined;
    await act(async () => {
      stands = await lines.current.write.removeLine('list-1', 'line-1');
    });

    expect(stands).toBe(false);
    expect(lines.current.shown).toEqual(['line-1', 'line-2', 'line-9']);
    expect(alertService.alert).toHaveBeenCalledTimes(1);
  });

  // A replay removes only these, never a line another member added since.
  it('takes the lines named off the list at once, sending exactly those', async () => {
    const server = new EdgeServer();
    const lines = onLines(server);

    act(() => {
      void lines.current.write.removeLines('list-1', ['line-1', 'line-9']);
    });
    await server.receives(BulkRemoveItemsFromShoppingListDocument);

    expect(server.requestsFor(BulkRemoveItemsFromShoppingListDocument)).toEqual(
      [
        {
          input: expect.objectContaining({
            shoppingListId: 'list-1',
            ids: ['line-1', 'line-9'],
          }),
        },
      ],
    );
    expect(lines.current.shown).toEqual(['line-2']);
  });

  it('takes more lines than the API takes in one removal off in several', async () => {
    const server = new EdgeServer().answers(
      BulkRemoveItemsFromShoppingListDocument,
      { bulkRemoveItemsFromShoppingList: null },
    );
    const lines = onLines(server);
    const ids = [
      'line-1',
      ...Array.from({ length: 199 }, (_, at) => `gone-${at}`),
      'line-9',
    ];

    let stands: boolean | undefined;
    await act(async () => {
      stands = await lines.current.write.removeLines('list-1', ids);
    });

    expect(stands).toBe(true);
    expect(
      server
        .requestsFor(BulkRemoveItemsFromShoppingListDocument)
        .map(({ input }) => input),
    ).toEqual([
      expect.objectContaining({ ids: ids.slice(0, 200) }),
      expect.objectContaining({ ids: ['line-9'] }),
    ]);
    expect(lines.current.shown).toEqual(['line-2']);
  });

  it.each([
    [
      'of a list being cleared',
      undefined,
      t('shoppingListScreens.failedToClear'),
    ],
    ['taken off for a reason', 'Not taken off', 'Not taken off'],
  ])(
    'puts refused lines %s back, and says so once',
    async (_, refused, said) => {
      const lines = onLines(
        new EdgeServer().answers(BulkRemoveItemsFromShoppingListDocument, {
          bulkRemoveItemsFromShoppingList: {
            __typename: 'ValidationError',
            code: ErrorCode.ValidationFailed,
            message: 'nope',
            issues: [{ path: 'ids' }],
          },
        }),
        refused,
      );

      let stands: boolean | undefined;
      await act(async () => {
        stands = await lines.current.write.removeLines('list-1', ['line-1']);
      });

      expect(stands).toBe(false);
      expect(lines.current.shown).toEqual(['line-1', 'line-2', 'line-9']);
      expect(alertService.alert).toHaveBeenCalledTimes(1);
      expect(alertService.alert).toHaveBeenCalledWith(t('labels.error'), said);
    },
  );
});
