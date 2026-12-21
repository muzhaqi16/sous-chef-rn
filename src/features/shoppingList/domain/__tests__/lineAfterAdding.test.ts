import {
  byId,
  CUP,
  GRAM,
  heldUnit,
  KILOGRAM,
  PIECE,
} from '#/test-utils/builders/measuringUnits';
import {
  lineAfterAdding,
  type LineAddition,
  type LineFigures,
} from '../lineAfterAdding';

const UNITS = byId([GRAM, KILOGRAM, CUP, PIECE].map(unit => heldUnit(unit)));

type Held = Parameters<typeof lineAfterAdding>[0];

const amountOf = (quantity: number, unit: { id: string } | null) => ({
  quantity,
  unitId: unit?.id ?? null,
});
const usd = (amount: number) => ({ amount, currencyCode: 'USD' });

/** A line still to buy, with no estimate or notes unless stated. */
const line = (
  quantity: number,
  unit: { id: string } | null,
  over: Partial<Held> = {},
): Held => ({
  amount: amountOf(quantity, unit),
  estimate: null,
  notes: null,
  isBought: false,
  ...over,
});

const after = (held: Held, added: LineAddition) =>
  lineAfterAdding(held, added, UNITS, String);

it.each<[string, Held, LineAddition, Partial<LineFigures>]>([
  [
    'adds up in the unit of a line still to buy',
    line(1, KILOGRAM),
    { amount: amountOf(500, GRAM) },
    { amount: amountOf(1.5, KILOGRAM), notes: null },
  ],
  [
    'counts an amount naming no unit in the line’s',
    line(2, KILOGRAM),
    { amount: amountOf(1, null) },
    { amount: amountOf(3, KILOGRAM) },
  ],
  [
    'counts a line naming no unit in pieces',
    line(2, null),
    { amount: amountOf(1, PIECE) },
    { amount: amountOf(3, null) },
  ],
  [
    'notes an amount no factor converts, and leaves the line’s',
    line(500, GRAM),
    { amount: amountOf(2, CUP) },
    { amount: amountOf(500, GRAM), notes: '+ 2 cup' },
  ],
  [
    'notes it after the notes there are, with the price it came with',
    line(500, GRAM, { notes: 'organic', estimate: usd(0.01) }),
    { amount: amountOf(2, CUP), estimate: usd(3) },
    {
      amount: amountOf(500, GRAM),
      estimate: usd(0.01),
      notes: 'organic; + 2 cup; est. 3 USD per 1 cup',
    },
  ],
  [
    'takes the notes an add states for the line’s',
    line(1, KILOGRAM, { notes: 'organic' }),
    { amount: amountOf(1, KILOGRAM), notes: 'plain' },
    { notes: 'plain' },
  ],
  [
    'states an add’s price for one of the line’s unit',
    line(1, KILOGRAM, { estimate: usd(5) }),
    { amount: amountOf(500, GRAM), estimate: usd(0.004) },
    { estimate: usd(4) },
  ],
  [
    'takes the amount added to a line that was bought',
    line(1.5, KILOGRAM, { isBought: true }),
    { amount: amountOf(2, KILOGRAM) },
    { amount: amountOf(2, KILOGRAM) },
  ],
  [
    'restates a bought line’s estimate in the unit it is bought in next',
    line(1, KILOGRAM, { isBought: true, estimate: usd(5) }),
    { amount: amountOf(500, GRAM) },
    { amount: amountOf(500, GRAM), estimate: usd(0.005) },
  ],
  [
    'drops that estimate where no factor converts it',
    line(1, KILOGRAM, { isBought: true, estimate: usd(5) }),
    { amount: amountOf(2, CUP) },
    { amount: amountOf(2, CUP), estimate: null },
  ],
  [
    'takes the amount added to a line that states none',
    line(0, null, { amount: null }),
    { amount: amountOf(500, GRAM) },
    { amount: amountOf(500, GRAM) },
  ],
])('%s', (_case, held, added, expected) => {
  expect(after(held, added)).toMatchObject(expected);
});
