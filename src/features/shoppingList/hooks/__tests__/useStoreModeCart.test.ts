import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import {
  aListLine,
  aShoppingList,
  type ShoppingListLineSeed,
} from '#/test-utils/builders/shoppingList';
import { counted } from '#/test-utils/countedEvents';
import { UpdateShoppingListItemDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { useStoreModeCart } from '../useStoreModeCart';
import { PIECE_ID } from '#/test-utils/builders/quantity';

const JIF = { id: 'jif-creamy', conceptIds: ['peanut-butter'] };

const usd = (amount: number) => ({ amount, currencyCode: 'USD' });

/** Two jars of peanut butter, the concept above the jar scanned. */
const peanutButter = (line: Partial<ShoppingListLineSeed> = {}) =>
  aListLine({
    id: 'pb',
    name: 'Peanut butter',
    itemId: 'peanut-butter',
    quantity: 2,
    ...line,
  });

interface Cart {
  toBuy?: ShoppingListLineSeed[];
  inCart?: ShoppingListLineSeed[];
  scanned?: Parameters<typeof useStoreModeCart>[1];
  currency?: string;
  server?: EdgeServer;
}

/** Store mode's cart for a scan, over the lines the device holds. */
function renderCart({
  toBuy = [],
  inCart = [],
  scanned = JIF,
  currency = 'USD',
  server = new EdgeServer(),
}: Cart = {}) {
  const lines = [...toBuy, ...inCart.map(line => ({ ...line, bought: true }))];
  return renderHookOnDevice(() => useStoreModeCart('list-1', scanned), {
    seed: [aShoppingList({ id: 'list-1', currency, lines })],
    link: server.link,
  }).result;
}

const sent = (server: EdgeServer) =>
  server.requestsFor(UpdateShoppingListItemDocument).map(({ input }) => input);

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useStoreModeCart', () => {
  it('finds the line to buy that names a concept above the product', () => {
    const cart = renderCart({
      toBuy: [
        aListLine({ id: 'milk', name: 'Milk', itemId: 'milk' }),
        peanutButter({ unit: 'jar', suggestedPrice: usd(3.49) }),
      ],
    });

    expect(cart.current.unit).toEqual(
      expect.objectContaining({ id: 'unit-jar', symbol: 'jar' }),
    );
    expect(cart.current.line).toEqual({
      id: 'pb',
      itemName: 'Peanut butter',
      requestedQuantity: 2,
      unitName: 'jar',
      estimatedPrice: 3.49,
    });
    expect(cart.current.inCart).toBe(false);
  });

  it('hints a typed estimate over the suggestion', () => {
    const cart = renderCart({
      toBuy: [
        peanutButter({
          itemId: 'jif-creamy',
          estimate: usd(4),
          suggestedPrice: usd(3.49),
        }),
      ],
    });

    expect(cart.current.line?.estimatedPrice).toBe(4);
  });

  it("hints no suggestion priced in another currency than the list's", () => {
    const toBuy = [
      peanutButter({
        suggestedPrice: { amount: 3.49, currencyCode: 'EUR' },
      }),
    ];

    expect(renderCart({ toBuy }).current.line?.estimatedPrice).toBeNull();
    expect(
      renderCart({ toBuy, currency: 'EUR' }).current.line?.estimatedPrice,
    ).toBe(3.49);
  });

  it('reports a product already in the cart, with no line to tick', () => {
    const cart = renderCart({ inCart: [peanutButter()] });

    expect(cart.current.line).toBeNull();
    expect(cart.current.inCart).toBe(true);
  });

  // A mark, not a flip: a line another member ticked stays in the cart.
  it.each([
    ['the product scanned', JIF, { itemId: 'jif-creamy' }],
    [
      "the scanned barcode's record, so the price lands on the product",
      { ...JIF, variationId: 'var-jif' },
      { variationId: 'var-jif' },
    ],
  ])(
    'ticks with no price by marking the line bought, naming %s',
    async (_, scanned, purchasedItem) => {
      const server = new EdgeServer().answers(UpdateShoppingListItemDocument, {
        updateShoppingListItem: null,
      });
      const cart = renderCart({ toBuy: [peanutButter()], scanned, server });

      let stands: boolean | undefined;
      await act(async () => {
        stands = await cart.current.tick('pb', null);
      });

      expect(stands).toBe(true);
      expect(sent(server)).toEqual([
        expect.objectContaining({
          purchaseTracking: { isPurchased: true, purchasedItem },
        }),
      ]);
      expect(counted('store_mode_item_ticked')).toEqual([{ via: 'scan' }]);
    },
  );

  it('records the total the sheet took as a price per unit', async () => {
    const server = new EdgeServer();
    const cart = renderCart({ toBuy: [peanutButter()], server });

    act(() => {
      void cart.current.tick('pb', {
        quantity: 2,
        totalPrice: 7,
        picked: null,
      });
    });
    await server.receives(UpdateShoppingListItemDocument);

    expect(sent(server)).toEqual([
      expect.objectContaining({
        purchaseTracking: {
          isPurchased: true,
          purchasedQuantity: { value: 2, unit: { id: PIECE_ID } },
          unitPrice: {
            money: { amount: '3.5', currencyCode: 'USD' },
            per: { value: 1, unit: { id: PIECE_ID } },
          },
          purchasedItem: { itemId: 'jif-creamy' },
        },
      }),
    ]);
  });
});
