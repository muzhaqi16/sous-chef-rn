import { FULL_LEVEL, PACKAGE_LEVELS } from '../openPackage';
import type { PantryItemBatch } from '../pantryItem';
import {
  boughtBeyond,
  countAtLevel,
  countOfPieces,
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

/** Unopened jars that say no size, unless said. */
const holding = (heldQuantity: number, over: Partial<Stack> = {}): Stack => ({
  quantity: heldQuantity,
  heldQuantity,
  fullPackages: Math.floor(heldQuantity),
  activeBatchCount: heldQuantity > 0 ? 1 : 0,
  netWeight: null,
  netWeightUnit: null,
  remaining: null,
  portionUnitId: null,
  portionsPerTrackingUnit: null,
  expiresOn: null,
  expiryKind: null,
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
const PIECES = { unit: { type: 'COUNT', isContainer: false } } as const;

/** How a stack is counted, with none of its purchases on the device. */
const countedBy = (stack: Stack): CountedBy => stockRecordOf(stack, []).counted;

/** Packages counted, the open one at the level `fraction` full; as recorded where none is said. */
const jars = (counted: CountedBy, packages: number, fraction?: number) => {
  if (counted.by !== 'level') throw new Error('not counted by a level');
  return countAtLevel(
    counted.open,
    packages,
    fraction === undefined
      ? counted.open.level
      : PACKAGE_LEVELS.indexOf(fraction),
  );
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
    by => jars(by, 2),
    { full: 1, part: 0.5, open: half, beyond: 0 },
  ],
  [
    '2 full tubs, one of them now half',
    holding(2),
    by => jars(by, 2, 1 / 2),
    { full: 1, part: 0.5, open: half, beyond: 0 },
  ],
  [
    'the open one fuller than recorded, which finds nothing',
    holding(1.25),
    by => jars(by, 2, 3 / 4),
    { full: 1, part: 0.75, open: { value: 0.75, of: 'package' }, beyond: 0 },
  ],
  [
    'the open one empty, which is one fewer',
    holding(2.5),
    by => jars(by, 3, 0),
    { full: 2, part: 0, open: NONE, beyond: 0 },
  ],
  [
    'a third of a 500 g bag, to the gram',
    holding(1, BAGS_OF_500),
    by => jars(by, 1, 1 / 3),
    { full: 0, part: 0.334, open: { value: 167, of: 'contents' }, beyond: 0 },
  ],
  [
    'seven eighths of a 2 fl oz bottle, between two half ounces',
    holding(1, BOTTLES_OF_2),
    by => jars(by, 1, 7 / 8),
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
    by => jars(by, 5),
    { full: 5, part: 0, open: NONE, beyond: 2 },
  ],
  [
    '4 jars, one of them half, where 2 were',
    holding(2),
    by => jars(by, 4, 1 / 2),
    { full: 3, part: 0.5, open: half, beyond: 2 },
  ],
  [
    '2 where nothing was',
    holding(0),
    by => jars(by, 2),
    { full: 2, part: 0, open: NONE, beyond: 2 },
  ],
  [
    'none',
    holding(2.5),
    by => jars(by, 0),
    { full: 0, part: 0, open: NONE, beyond: 0 },
  ],
  [
    '18 eggs where a dozen were',
    holding(12, PIECES),
    () => countOfPieces(18),
    { full: 18, part: 0, open: NONE, beyond: 6 },
  ],
  [
    'an onion and a half where 2 were',
    holding(2, PIECES),
    () => countOfPieces(1.5),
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

it.each<[string, Stack, CountedBy]>([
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
])('asks for %s', (_stack, stack, expected) => {
  expect(countedBy(stack)).toEqual(expected);
});

it('records nothing for a count left as it opened', () => {
  const by = countedBy(holding(2.3));

  expect(isAsRecorded(by, jars(by, 3))).toBe(true);
  expect(isAsRecorded(by, jars(by, 2))).toBe(false);
  expect(isAsRecorded(by, jars(by, 3, PACKAGE_LEVELS[FULL_LEVEL]))).toBe(false);
});

it.each([
  ['the open one right', holding(2), 4, undefined, null, null],
  ['the open one wrong too', holding(2), 4, 1 / 2, [1, 0.5], null],
  ['nothing there before', holding(0), 2, undefined, null, null],
  [
    'nothing there before, and one opened',
    holding(0),
    2,
    1 / 2,
    null,
    [1, 0.5],
  ],
])(
  'restocks what was bought beyond the record: %s',
  (_case, stack, packages, level, before, after) => {
    const by = countedBy(stack);
    const counts = (count: CountOfPackages | null) =>
      count && [count.full, count.part];
    const restocked = boughtBeyond(by, jars(by, packages, level));

    expect(restocked.bought).toBe(2);
    expect(counts(restocked.before)).toEqual(before);
    expect(counts(restocked.after)).toEqual(after);
  },
);

describe('the stock a find joins', () => {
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
    storeName: null,
    costPerUnit: null,
    totalCost: null,
    purchasedOn: null,
    createdAt: '2026-12-01T12:00:00.000Z',
    depletedAt: null,
    notes: null,
    ...over,
  });
  const opened = bought({ id: 'open', isOpened: true, expiresOn: JAN_5 });
  const sealed = bought({ id: 'sealed', expiresOn: JAN_20 });

  it.each([
    [
      'the sealed ones, though the open one is due sooner',
      [opened, sealed],
      JAN_20,
    ],
    ['the open one, with no other', [opened], JAN_5],
    ['none, where all are used up', [], null],
  ])('is %s', (_joined, batches, expiresOn) => {
    const stack = holding(batches.length, {
      activeBatchCount: batches.length,
      expiresOn: JAN_5,
    });

    expect(stockRecordOf(stack, batches).joins?.expiresOn ?? null).toBe(
      expiresOn,
    );
  });
});
