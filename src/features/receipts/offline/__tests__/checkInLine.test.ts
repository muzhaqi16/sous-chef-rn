import { ReceiptMatchMethod, UnitType } from '#graphql/generated/schemaTypes';
import { checkInLineToSend } from '../checkInLine';
import { lineChoice } from '../../__tests__/helpers/receiptFixtures';
import { pickedPurchase } from '#/test-utils/builders/receipt';

/** What a line sends, or what it still needs. */
const checkInLineOf = (source: Parameters<typeof checkInLineToSend>[0]) => {
  const built = checkInLineToSend(source);
  return 'line' in built ? { input: built.line.input } : built;
};

const IDS = {
  purchaseId: 'pur-1',
  pantryItemId: 'pi-1',
  newItemId: 'item-new',
};
const MAYO = { index: 24, printed: 'MAYONNAISE AC', discount: 1 };
const EGGS_LINE = {
  id: 'line-eggs',
  quantity: 12,
  unit: { id: 'unit-pc', type: UnitType.Count },
  purchaseInfo: { purchasedQuantity: null },
};

describe('checkInLineOf', () => {
  it('states a coupon apart from the total paid', () => {
    expect(
      checkInLineOf({
        line: MAYO,
        choice: lineChoice({ itemId: 'item-mayo', price: 6.49 }),
        ids: IDS,
        currencyCode: 'USD',
        heldUnit: null,
        proposed: {
          itemId: 'item-mayo',
          method: ReceiptMatchMethod.Search,
          preselected: true,
        },
      }),
    ).toEqual({
      input: {
        purchaseId: 'pur-1',
        pantryItemId: 'pi-1',
        item: { id: 'item-mayo' },
        stockAmount: { packages: { count: 1 } },
        totalPrice: { amount: '6.49', currencyCode: 'USD' },
        discount: { amount: '1', currencyCode: 'USD' },
        rawText: 'MAYONNAISE AC',
        resolvedBy: ReceiptMatchMethod.Search,
        wasEdited: false,
      },
    });
  });

  it('sends a line its discount made free at nothing paid', () => {
    const result = checkInLineOf({
      line: { index: 3, printed: 'BOGO CHIPS', discount: 3.99 },
      choice: lineChoice({ itemId: 'item-chips', price: 0 }),
      ids: IDS,
      currencyCode: 'USD',
      heldUnit: null,
    });

    expect(result).toMatchObject({
      input: {
        totalPrice: { amount: '0', currencyCode: 'USD' },
        discount: { amount: '3.99', currencyCode: 'USD' },
      },
    });
  });

  it("names a typed product inline under the line's minted item id", () => {
    const result = checkInLineOf({
      line: { index: 5, printed: 'CUBANELLE PEPPE' },
      choice: lineChoice({
        itemId: null,
        itemName: ' Cubanelle pepper ',
        price: 3.5,
      }),
      ids: IDS,
      currencyCode: 'USD',
      heldUnit: null,
    });

    expect(result).toMatchObject({
      input: {
        item: { inline: { id: 'item-new', name: 'Cubanelle pepper' } },
        resolvedBy: null,
        wasEdited: true,
      },
    });
    expect(result).not.toHaveProperty('input.discount');
  });

  it('ticks the list line it matches, and can leave the pantry alone', () => {
    const result = checkInLineOf({
      line: { index: 0, printed: 'EGGS' },
      choice: lineChoice({ itemId: 'item-eggs', price: 4.2, notStocked: true }),
      ids: IDS,
      currencyCode: 'USD',
      listLine: EGGS_LINE,
      heldUnit: null,
    });

    expect(result).toMatchObject({
      input: {
        shoppingListItemId: 'line-eggs',
        shouldAddToPantry: false,
      },
    });
    expect(result).not.toHaveProperty('input.pantryItemId');
  });

  // An amount sent is one the receipt stated: the API prices each unit from it.
  it.each([
    ['leaves out the amount of a line that prints none', 1, undefined],
    [
      'states a printed count in the unit of the list line',
      12,
      { measured: { value: 12, unit: { id: 'unit-pc' } } },
    ],
  ])('%s', (_case, quantity, stockAmount) => {
    const result = checkInLineToSend({
      line: { index: 0, printed: 'EGGS' },
      choice: lineChoice({ itemId: 'item-eggs', quantity, price: 4.2 }),
      ids: IDS,
      currencyCode: 'USD',
      listLine: EGGS_LINE,
      heldUnit: null,
    });

    if (!('line' in result)) throw new Error('The line was held back');
    expect(result.line.input.stockAmount).toEqual(stockAmount);
    expect(result.line.input.totalPrice).toEqual({
      amount: '4.2',
      currencyCode: 'USD',
    });
    // The pantry row shows the twelve either way.
    expect(result.line.amount).toEqual({
      measured: { quantity: 12, unitId: 'unit-pc' },
    });
  });

  it('holds back a count a counted list line cannot read, to ask its amount', () => {
    // "EGGS 2 @ 4.20": two cartons, or two eggs? The API would count two eggs.
    expect(
      checkInLineOf({
        line: { index: 0, printed: 'EGGS' },
        choice: lineChoice({ itemId: 'item-eggs', quantity: 2, price: 8.4 }),
        ids: IDS,
        currencyCode: 'USD',
        listLine: EGGS_LINE,
        heldUnit: null,
      }),
    ).toEqual({ needs: 'amount' });
  });

  it('marks a proposal the user replaced as edited', () => {
    const result = checkInLineOf({
      line: { index: 1, printed: 'AL FRESCO RED PEPP' },
      choice: lineChoice({ itemId: 'item-sausage', price: 6.49 }),
      ids: IDS,
      currencyCode: 'USD',
      heldUnit: null,
      proposed: {
        itemId: 'item-pesto',
        method: ReceiptMatchMethod.Search,
        preselected: true,
      },
    });

    expect(result).toMatchObject({
      input: { resolvedBy: ReceiptMatchMethod.Search, wasEdited: true },
    });
  });

  it('marks a suggestion the user picked as their choice, so the API learns it', () => {
    const result = checkInLineOf({
      line: { index: 1, printed: 'A-POTATO RUSSET ORG 3 LB' },
      choice: lineChoice({ itemId: 'item-potatoes', price: 3.99 }),
      ids: IDS,
      currencyCode: 'USD',
      heldUnit: null,
      proposed: {
        itemId: 'item-potatoes',
        method: ReceiptMatchMethod.Search,
        preselected: false,
      },
    });

    expect(result).toMatchObject({
      input: { resolvedBy: ReceiptMatchMethod.Search, wasEdited: true },
    });
  });

  it.each([
    ['item', lineChoice({ itemId: null, itemName: '  ', price: 1 })],
    ['unit', lineChoice({ itemId: 'item-1', quantity: 0.5, price: 1 })],
    ['price', lineChoice({ itemId: 'item-1', price: 0 })],
  ])('asks for the %s a line lacks', (needs, choice) => {
    expect(
      checkInLineOf({
        line: { index: 0, printed: 'X' },
        choice,
        ids: IDS,
        currencyCode: 'USD',
        heldUnit: null,
      }),
    ).toEqual({ needs });
  });

  // IN-01: the spinach whose price went unread goes in at once, its cost
  // unknown: no total is stated, so the API observes no price and counts none.
  it('sends a line whose total went unread with no total, never zero', () => {
    const result = checkInLineOf({
      line: { index: 2, printed: 'SPINACH 10OZ' },
      choice: lineChoice({ itemId: 'item-spinach', price: null }),
      ids: IDS,
      currencyCode: 'USD',
      heldUnit: null,
    });

    expect(result).toMatchObject({ input: { item: { id: 'item-spinach' } } });
    expect(result).not.toHaveProperty('input.totalPrice');
  });

  it('states a coupon on a line whose total went unread', () => {
    const result = checkInLineOf({
      line: MAYO,
      choice: lineChoice({ itemId: 'item-mayo', price: null }),
      ids: IDS,
      currencyCode: 'USD',
      heldUnit: null,
    });

    expect(result).toMatchObject({
      input: { discount: { amount: '1', currencyCode: 'USD' } },
    });
    expect(result).not.toHaveProperty('input.totalPrice');
  });

  // IN-04: the receipt for the 12 eggs already moved to the pantry fills in
  // that purchase: no stack, no list tick, no second purchase.
  it('sends the receipt for a picked earlier purchase as that purchase, stocking nothing', () => {
    const result = checkInLineOf({
      line: { index: 3, printed: 'EGGS LG 12CT' },
      choice: lineChoice({
        itemId: 'item-eggs',
        price: 4,
        notStocked: true,
        existingPurchase: pickedPurchase('IN-04-existing-purchase', 3),
      }),
      ids: IDS,
      currencyCode: 'USD',
      listLine: EGGS_LINE,
      heldUnit: null,
    });

    expect(result).toMatchObject({
      input: {
        purchaseId: 'pur-1',
        shouldAddToPantry: false,
        existingPurchase: { id: 'IN-04-existing-purchase', version: 3 },
        totalPrice: { amount: '4', currencyCode: 'USD' },
      },
    });
    expect(result).not.toHaveProperty('input.pantryItemId');
    expect(result).not.toHaveProperty('input.shoppingListItemId');
    // The receipt printed no amount, so the purchase's own stands.
    expect(result).not.toHaveProperty('input.stockAmount');
  });

  it('holds back a line whose purchase was not picked as it reads, to pick it again', () => {
    const result = checkInLineOf({
      line: { index: 3, printed: 'EGGS LG 12CT' },
      choice: lineChoice({
        itemId: 'item-eggs',
        price: 4,
        notStocked: true,
        existingPurchase: {
          id: 'IN-04-existing-purchase',
          seen: pickedPurchase('another-purchase').seen,
        },
      }),
      ids: IDS,
      currencyCode: 'USD',
      heldUnit: null,
    });

    expect(result).toEqual({ needs: 'purchase' });
  });
});
