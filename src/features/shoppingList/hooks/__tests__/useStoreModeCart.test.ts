import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import {
  holdListsInReplica,
  landLines,
  landLists,
  listLine,
  type ListLine,
} from '#/test-utils/fixtures/shoppingListFixtures';
import { useStoreModeCart } from '../useStoreModeCart';
import { asAbbreviation } from '#/test-utils/fixtures/unitLabels';
import { money } from '#/test-utils/fixtures/money';

const mockClaimPurchased = jest.fn();
const mockRecordPurchase = jest.fn();
jest.mock('../mutations/useToggleShoppingItem', () => ({
  useToggleShoppingItem: () => ({
    claimPurchased: (...args: unknown[]) => mockClaimPurchased(...args),
    recordPurchase: (...args: unknown[]) => mockRecordPurchase(...args),
  }),
}));

holdListsInReplica();

const LIST = 'list-1';
const JIF = { id: 'jif-creamy', conceptIds: ['peanut-butter'] };

interface LineSeed {
  id: string;
  itemId: string;
  itemName: string;
  estimated?: number | null;
  suggested?: number | null;
  suggestedIn?: string;
  unitId?: string;
}

const node = (
  {
    id,
    itemId,
    itemName,
    estimated = null,
    suggested = null,
    suggestedIn = 'USD',
    unitId,
  }: LineSeed,
  bought: boolean,
): ListLine => ({
  ...listLine(id, itemName, { bought }),
  quantity: 2,
  unitName: 'jar',
  unit: unitId
    ? asAbbreviation({
        __typename: 'Unit',
        id: unitId,
        name: 'jar',
        symbol: 'jar',
      })
    : null,
  priceEstimate: {
    __typename: 'PriceEstimate',
    estimated: estimated === null ? null : money(estimated),
  },
  suggestedPrice:
    suggested === null
      ? null
      : {
          __typename: 'PriceSuggestion',
          price: money(suggested, suggestedIn),
        },
  item: { __typename: 'Item', id: itemId },
});

/** The list as store mode holds it: its lines to buy and those in the cart. */
function renderCart(
  toBuy: LineSeed[],
  inCart: LineSeed[] = [],
  scanned: Parameters<typeof useStoreModeCart>[1] = JIF,
  listCurrency = 'USD',
) {
  landLists([{ __typename: 'ShoppingList', id: LIST, currency: listCurrency }]);
  landLines(LIST, [
    ...toBuy.map(line => node(line, false)),
    ...inCart.map(line => node(line, true)),
  ]);
  // No operation mocks: the hook answers from the rows alone.
  return renderHookWithApollo(() => useStoreModeCart(LIST, scanned), {
    operationMocks: [],
  });
}

describe('useStoreModeCart', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('finds the line to buy that names a concept above the product', () => {
    const { result } = renderCart([
      { id: 'milk', itemId: 'milk', itemName: 'Milk' },
      {
        id: 'pb',
        itemId: 'peanut-butter',
        itemName: 'Peanut butter',
        suggested: 3.49,
        unitId: 'unit-jar',
      },
    ]);

    expect(result.current.unit).toEqual(
      expect.objectContaining({ id: 'unit-jar', symbol: 'jar' }),
    );
    expect(result.current.line).toEqual({
      id: 'pb',
      itemName: 'Peanut butter',
      requestedQuantity: 2,
      unitName: 'jar',
      estimatedPrice: 3.49,
    });
    expect(result.current.inCart).toBe(false);
  });

  it('hints a typed estimate over the suggestion', () => {
    const { result } = renderCart([
      {
        id: 'pb',
        itemId: 'jif-creamy',
        itemName: 'Jif',
        estimated: 4,
        suggested: 3.49,
      },
    ]);

    expect(result.current.line?.estimatedPrice).toBe(4);
  });

  it("hints no suggestion priced in another currency than the list's", () => {
    const line = {
      id: 'pb',
      itemId: 'jif-creamy',
      itemName: 'Jif',
      suggested: 3.49,
      suggestedIn: 'EUR',
    };

    expect(renderCart([line]).result.current.line?.estimatedPrice).toBeNull();
    expect(
      renderCart([line], [], JIF, 'EUR').result.current.line?.estimatedPrice,
    ).toBe(3.49);
  });

  it('reports a product already in the cart, with no line to tick', () => {
    const { result } = renderCart(
      [],
      [{ id: 'pb', itemId: 'peanut-butter', itemName: 'Peanut butter' }],
    );

    expect(result.current.line).toBeNull();
    expect(result.current.inCart).toBe(true);
  });

  // A claim, not a flip: a line another member ticked stays in the cart.
  it('ticks with no price by claiming the line purchased', async () => {
    mockClaimPurchased.mockResolvedValue(true);
    const { result } = renderCart([]);

    await expect(result.current.tick('pb', null)).resolves.toBe(true);
    expect(mockClaimPurchased).toHaveBeenCalledWith('pb', {
      itemId: 'jif-creamy',
    });
    expect(mockRecordPurchase).not.toHaveBeenCalled();
  });

  it("names the scanned barcode's record as what was bought, so the price lands on the product", async () => {
    mockClaimPurchased.mockResolvedValue(true);
    const { result } = renderCart([], [], { ...JIF, variationId: 'var-jif' });

    await result.current.tick('pb', null);

    expect(mockClaimPurchased).toHaveBeenCalledWith('pb', {
      variation: 'var-jif',
    });
  });

  it('records the total the sheet took as a price per unit', async () => {
    mockRecordPurchase.mockResolvedValue(true);
    const { result } = renderCart([]);

    await result.current.tick('pb', { quantity: 2, totalPrice: 7 });

    expect(mockRecordPurchase).toHaveBeenCalledWith(
      'pb',
      { purchasedQuantity: 2, purchasedPrice: 3.5 },
      { itemId: 'jif-creamy' },
    );
    expect(mockClaimPurchased).not.toHaveBeenCalled();
  });
});
