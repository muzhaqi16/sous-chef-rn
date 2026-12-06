import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import {
  aListLine,
  aShoppingList,
  type ShoppingListLineSeed,
} from '#/test-utils/builders/shoppingList';
import { UpdateShoppingListItemDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { usePaginatedShoppingItems } from '#features/shoppingList/hooks/usePaginatedShoppingItems';
import { t } from '#i18n';
import { alertService } from '#services/alertService';
import { usePurchaseListLine } from '../listWrites';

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
        idempotencyKey: expect.any(String),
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
          purchasedItem: { variation: 'var-1' },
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

describe('a recorded purchase', () => {
  it("sends the amounts and the product, priced in the list's currency, showing the line bought while it is sent", async () => {
    const server = new EdgeServer();
    const list = onList(server);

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
        idempotencyKey: expect.any(String),
        id: 'line-1',
        version: 3,
        purchaseTracking: {
          isPurchased: true,
          purchasedQuantity: 2,
          purchasedPrice: { amount: 4.5, currencyCode: 'EUR' },
          purchasedItem: { variation: 'var-1' },
        },
      },
    ]);
    expect(list.current.bought.map(line => line.id)).toEqual(['line-1']);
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
            purchasedQuantity: 2,
            purchasedPrice: { amount: 4.5, currencyCode: 'EUR' },
          },
          unit: null,
          unitName: null,
          amount: null,
        },
        shoppingList: { id: 'list-1' },
      },
    });
    const list = onList(server);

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

  it('sends no price when none was paid, and drops a refused record, saying why', async () => {
    const server = refusing();
    const list = onList(server);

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
        purchaseTracking: { isPurchased: true, purchasedQuantity: 2 },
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
