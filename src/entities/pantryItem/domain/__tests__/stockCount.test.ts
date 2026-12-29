import { FULL_LEVEL } from '#domain/partLevels';
import type { PantryItemBatch } from '../pantryItem';
import {
  boughtBeyond,
  countOfOnes,
  countOfPortions,
  type CountedBy,
  type CountOfPackages,
  isAsRecorded,
  packagesBeyond,
  stockRecordOf,
} from '../stockCount';

type Stack = Parameters<typeof stockRecordOf>[0];

const JAN_5 = '2030-01-05';
const JAN_20 = '2030-01-20';
/** When a package dated January 20 arrived, and when it was opened. */
const DEC_31 = '2029-12-31T12:00:00.000Z';
const JAN_4 = '2030-01-04T12:00:00.000Z';

/** Unopened jars that say no size, unless said. */
const holding = (heldQuantity: number, over: Partial<Stack> = {}): Stack => ({
  quantity: heldQuantity,
  heldQuantity,
  fullPackages: Math.floor(heldQuantity),
  activeBatchCount: heldQuantity > 0 ? 1 : 0,
  displayUnit: null,
  netWeight: null,
  netWeightUnit: null,
  remaining: null,
  portionUnitId: null,
  portionsPerTrackingUnit: null,
  remainingPortions: null,
  remainingNetWeight: null,
  expiresOn: null,
  expiryKind: null,
  shelfLifeDays: null,
  storageState: 'NONE',
  storageLocationType: null,
  itemStorageState: 'NONE',
  unit: { type: 'COUNT', isContainer: true },
  ...over,
});

const GRAMS = {
  id: 'g',
  name: 'gram',
  symbol: 'g',
  type: 'WEIGHT',
  isDisplayedAsFraction: false,
  step: 1,
} as const;
const inGrams = (value: number) => {
  const reading = { value, unitId: 'g', symbol: 'g' };
  return { ...reading, metric: reading, imperial: reading };
};
const BAGS_OF_500 = { netWeight: 500, netWeightUnit: GRAMS };
const BOTTLES_OF_2 = {
  netWeight: 2,
  netWeightUnit: { ...GRAMS, id: 'floz', type: 'VOLUME', step: 0.5 },
} as const;
const CARTON_OF_12 = { portionUnitId: 'pc', portionsPerTrackingUnit: 12 };
/** One of 12 nobody opened, and half of one of 18. */
const TWO_SIZES = { ...CARTON_OF_12, remainingPortions: 21 };
const PIECES = { unit: { type: 'COUNT', isContainer: false } } as const;

/** One of its purchases: an unopened one that says nothing of itself. */
const bought = (over: Partial<PantryItemBatch>): PantryItemBatch => ({
  id: 'batch',
  pantryItemId: 'cans',
  batchNumber: 1,
  quantity: 1,
  status: 'ACTIVE',
  isOpened: false,
  openedAt: null,
  expiresOn: null,
  expiryKind: 'LABEL',
  wasPastDateWhenFrozen: false,
  isExpiryManual: false,
  netWeight: null,
  netWeightUnit: null,
  packageSize: null,
  remaining: null,
  remainingNetWeight: null,
  portionsPerTrackingUnit: null,
  store: null,
  unitPrice: null,
  totalPrice: null,
  totalCost: null,
  purchasedOn: null,
  createdAt: '2026-12-01T12:00:00.000Z',
  depletedAt: null,
  notes: null,
  ...over,
});

/** How a stack is counted, with none of its purchases on the device unless said. */
const countedBy = (stack: Stack, batches: PantryItemBatch[] = []): CountedBy =>
  stockRecordOf(stack, batches).counted;

/** So many of them, the last a part: jars, or pieces. */
const ones = (counted: CountedBy, amount: number) => {
  if (counted.by !== 'ones') throw new Error('not counted one by one');
  return countOfOnes(counted.open, amount);
};
const cartons = (_counted: CountedBy, packages: number, left: number) =>
  countOfPortions(packages, left, 12);

const NONE = { value: 0, of: 'package' };
const half = { value: 0.5, of: 'package' };

it.each<
  [
    string,
    Stack,
    (counted: CountedBy) => CountOfPackages,
    { full: number; part: number; open: object; beyond: number },
  ]
>([
  [
    '2 of 3 jars, the open one half full as recorded',
    holding(2.5),
    by => ones(by, 1.5),
    { full: 1, part: 0.5, open: half, beyond: 0 },
  ],
  [
    '2 full tubs, one of them now half',
    holding(2),
    by => ones(by, 1.5),
    { full: 1, part: 0.5, open: half, beyond: 0 },
  ],
  [
    'the open one fuller than recorded, which finds nothing',
    holding(1.25),
    by => ones(by, 1.75),
    { full: 1, part: 0.75, open: { value: 0.75, of: 'package' }, beyond: 0 },
  ],
  [
    'an open one two fifths full, as it was typed',
    holding(1, BAGS_OF_500),
    by => ones(by, 0.4),
    { full: 0, part: 0.4, open: { value: 0.4, of: 'package' }, beyond: 0 },
  ],
  [
    'the open one empty, which is one fewer',
    holding(2.5),
    by => ones(by, 2),
    { full: 2, part: 0, open: NONE, beyond: 0 },
  ],
  [
    'a third of a 500 g bag, to the gram',
    holding(1, BAGS_OF_500),
    by => ones(by, 1 / 3),
    { full: 0, part: 0.334, open: { value: 167, of: 'contents' }, beyond: 0 },
  ],
  [
    'seven eighths of a 2 fl oz bottle, between two half ounces',
    holding(1, BOTTLES_OF_2),
    by => ones(by, 7 / 8),
    {
      full: 0,
      part: 0.875,
      open: { value: 1.75, of: 'contents' },
      beyond: 0,
    },
  ],
  [
    '5 cans where 3 were',
    holding(3),
    by => ones(by, 5),
    { full: 5, part: 0, open: NONE, beyond: 2 },
  ],
  [
    '4 jars, one of them half, where 2 were',
    holding(2),
    by => ones(by, 3.5),
    { full: 3, part: 0.5, open: half, beyond: 2 },
  ],
  [
    '2 where nothing was',
    holding(0),
    by => ones(by, 2),
    { full: 2, part: 0, open: NONE, beyond: 2 },
  ],
  [
    'none',
    holding(2.5),
    by => ones(by, 0),
    { full: 0, part: 0, open: NONE, beyond: 0 },
  ],
  [
    '18 eggs where a dozen were',
    holding(12, PIECES),
    by => ones(by, 18),
    { full: 18, part: 0, open: NONE, beyond: 6 },
  ],
  [
    'an onion and a half where 2 were',
    holding(2, PIECES),
    by => ones(by, 1.5),
    { full: 1, part: 0.5, open: half, beyond: 0 },
  ],
  [
    '2 cartons of eggs, 5 in the open one',
    holding(1.5, CARTON_OF_12),
    by => cartons(by, 2, 5),
    { full: 1, part: 5 / 12, open: { value: 5, of: 'portions' }, beyond: 0 },
  ],
  [
    'a carton with every egg in it',
    holding(0.5, CARTON_OF_12),
    by => cartons(by, 1, 12),
    { full: 1, part: 0, open: NONE, beyond: 0 },
  ],
])('counts %s', (_count, stack, count, { beyond, ...expected }) => {
  const by = countedBy(stack);
  const counted = count(by);

  expect(counted).toEqual(expected);
  expect(packagesBeyond(by, counted)).toBe(beyond);
});

it.each<[string, Stack, CountedBy, PantryItemBatch[]?]>([
  [
    'loose rice, by its weight',
    holding(500, { unit: { type: 'WEIGHT', isContainer: false } }),
    { by: 'amount', of: 'measure' },
  ],
  [
    'two part-used jars, as one amount of jars',
    holding(1.3, { quantity: 2, fullPackages: 0 }),
    { by: 'amount', of: 'packages' },
  ],
  [
    'two part-used bags, by what they weigh together',
    holding(1.3, {
      ...BAGS_OF_500,
      quantity: 2,
      fullPackages: 0,
      remaining: inGrams(650),
    }),
    { by: 'amount', of: 'contents' },
  ],
  [
    'two part-used cartons, by the eggs in them',
    holding(1.5, { ...CARTON_OF_12, fullPackages: 0 }),
    { by: 'amount', of: 'portions' },
  ],
  [
    'a carton nobody opened, with all its eggs',
    holding(1, CARTON_OF_12),
    { by: 'portions', packages: 1, left: 12, each: 12 },
  ],
  [
    'an open carton of 18 beside one of 12, by the 18 it held',
    holding(1.5, TWO_SIZES),
    { by: 'portions', packages: 2, left: 9, each: 18 },
    [
      bought({ id: '12', portionsPerTrackingUnit: 12 }),
      bought({
        id: '18',
        quantity: 0.5,
        isOpened: true,
        portionsPerTrackingUnit: 18,
      }),
    ],
  ],
  [
    'cartons of two sizes, by the eggs in them where nothing says which is open',
    holding(1.5, TWO_SIZES),
    { by: 'amount', of: 'portions' },
  ],
  [
    'a dozen eggs, by the piece',
    holding(12, PIECES),
    {
      by: 'ones',
      held: 12,
      open: { left: 1, level: FULL_LEVEL, others: 11, size: null },
    },
  ],
  [
    'one avocado, by how much of it is left',
    holding(1, PIECES),
    {
      by: 'ones',
      held: 1,
      open: { left: 1, level: FULL_LEVEL, others: 0, size: null },
    },
  ],
])('asks for %s', (_stack, stack, expected, batches = []) => {
  expect(countedBy(stack, batches)).toEqual(expected);
});

it('records nothing for a count left as it opened', () => {
  const by = countedBy(holding(2.3));

  expect(isAsRecorded(by, ones(by, 2.3))).toBe(true);
  expect(isAsRecorded(by, ones(by, 2))).toBe(false);
  expect(isAsRecorded(by, ones(by, 3))).toBe(false);
});

it.each([
  ['the open one right', holding(2), 4, null, null],
  ['the open one wrong too', holding(2), 3.5, [1, 0.5], null],
  ['nothing there before', holding(0), 2, null, null],
  ['nothing there before, and one opened', holding(0), 1.5, null, [1, 0.5]],
])(
  'restocks what was bought beyond the record: %s',
  (_case, stack, amount, before, after) => {
    const by = countedBy(stack);
    const counts = (count: CountOfPackages | null) =>
      count && [count.full, count.part];
    const restocked = boughtBeyond(by, ones(by, amount));

    expect(restocked.bought).toBe(2);
    expect(counts(restocked.before)).toEqual(before);
    expect(counts(restocked.after)).toEqual(after);
  },
);

describe('the stock a find joins', () => {
  const opened = bought({ id: 'open', isOpened: true, expiresOn: JAN_5 });
  const sealed = bought({ id: 'sealed', expiresOn: JAN_20 });

  it.each([
    [
      'the sealed ones, though the open one is due sooner',
      [opened, sealed],
      JAN_20,
    ],
    ['the open one, with no other', [opened], JAN_5],
    [
      'one opened by hand, under the date it had sealed',
      [{ ...opened, openedAt: JAN_4, createdAt: DEC_31 }],
      JAN_20,
    ],
    ['none, where all are used up', [], null],
  ])('is %s', (_joined, batches, expiresOn) => {
    const stack = holding(batches.length, {
      activeBatchCount: batches.length,
      expiresOn: JAN_5,
      shelfLifeDays: 20,
    });

    expect(stockRecordOf(stack, batches).joins?.expiresOn ?? null).toBe(
      expiresOn,
    );
  });
});
