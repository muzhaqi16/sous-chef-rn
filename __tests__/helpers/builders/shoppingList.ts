/**
 * Shopping lists and their lines in the app's terms. A test states only what
 * it turns on: a list is the person's own, in no home, priced in the
 * account's currency and asking what a line cost; a line is to buy, with no
 * unit and no price. Every other field is the server's, completed from the SDL.
 */
import type { Money } from '#domain/money';
import {
  landLines,
  landLists,
  listLine,
  ownShoppingList,
} from '../fixtures/shoppingListFixtures';
import { asAbbreviation } from '../fixtures/unitLabels';
import type { Seed } from './seed';

export interface ShoppingListLineSeed {
  id: string;
  name?: string;
  quantity?: number;
  /** The symbol of the unit it counts in. */
  unit?: string;
  /** The catalog item it names. */
  itemId?: string;
  bought?: boolean;
  /** A price the person typed for one. */
  estimate?: Money;
  /** The price the app suggests for one. */
  suggestedPrice?: Money;
  /** The server's version of the line, which a write sends as its lock. */
  version?: number;
}

export interface ShoppingListSeed {
  id: string;
  name?: string;
  currency?: string | null;
  tracksPrices?: boolean;
  lines?: readonly ShoppingListLineSeed[];
}

export const aListLine = (line: ShoppingListLineSeed): ShoppingListLineSeed =>
  line;

const unitRow = (symbol: string) =>
  asAbbreviation({
    __typename: 'Unit',
    id: `unit-${symbol}`,
    name: symbol,
    symbol,
  });

const lineRow = ({
  id,
  name = 'Milk',
  quantity,
  unit,
  itemId,
  bought = false,
  estimate,
  suggestedPrice,
  version,
}: ShoppingListLineSeed) => ({
  ...listLine(id, name, { quantity, bought }),
  ...(quantity !== undefined && { quantityInput: String(quantity) }),
  unit: unit === undefined ? null : unitRow(unit),
  unitName: null,
  amount: null,
  priceEstimate: { estimated: estimate ?? null },
  suggestedPrice: suggestedPrice ? { price: suggestedPrice } : null,
  ...(itemId !== undefined && { item: { id: itemId } }),
  ...(version !== undefined && { version }),
});

/**
 * A list the device holds whole, with its lines. Landed again, it is the
 * server's newer copy, as an edit made on another device reaches this one.
 */
export const aShoppingList = ({
  id,
  name = 'Groceries',
  currency = null,
  tracksPrices = true,
  lines = [],
}: ShoppingListSeed): Seed => ({
  land() {
    landLists([
      { ...ownShoppingList(id, name), currency, priceTracking: tracksPrices },
    ]);
    landLines(id, lines.map(lineRow));
  },
});
