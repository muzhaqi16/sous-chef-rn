/**
 * Shopping lists and their lines in the app's terms. A test states only what
 * it turns on: a list is the person's own, in no home; a line is to buy, with
 * no unit. Every other field is the server's, completed from the SDL.
 */
import {
  landLines,
  landLists,
  listLine,
  ownShoppingList,
} from '../fixtures/shoppingListFixtures';
import type { Seed } from './seed';

export interface ShoppingListLineSeed {
  id: string;
  name?: string;
  quantity?: number;
  /** The server's version of the line, which a write sends as its lock. */
  version?: number;
}

export interface ShoppingListSeed {
  id: string;
  name?: string;
  lines?: readonly ShoppingListLineSeed[];
}

export const aListLine = (line: ShoppingListLineSeed): ShoppingListLineSeed =>
  line;

const lineRow = ({
  id,
  name = 'Milk',
  quantity,
  version,
}: ShoppingListLineSeed) => ({
  ...listLine(id, name, { quantity }),
  ...(quantity !== undefined && { quantityInput: String(quantity) }),
  unit: null,
  unitName: null,
  amount: null,
  ...(version !== undefined && { version }),
});

/**
 * A list the device holds whole, with its lines. Landed again, it is the
 * server's newer copy, as an edit made on another device reaches this one.
 */
export const aShoppingList = ({
  id,
  name = 'Groceries',
  lines = [],
}: ShoppingListSeed): Seed => ({
  land() {
    landLists([ownShoppingList(id, name)]);
    landLines(id, lines.map(lineRow));
  },
});
