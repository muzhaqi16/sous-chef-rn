import {
  activeInUseOrder,
  areOneSize,
  byUseOrder,
  drawFrom,
  insideAfter,
  insideAtShare,
  narrowedTo,
  openPackagePieces,
  packageHeld,
  packagesIn,
  purchasesOf,
  recountEach,
  recountTo,
  stackOf,
  type StockPackage,
} from '../packages';

const JAN_5 = '2030-01-05';
const JAN_20 = '2030-01-20';

/** A closed package of one, undated, unweighed and unpriced unless stated. */
const pack = (
  id: string,
  fields: Partial<StockPackage> = {},
): StockPackage => ({
  id,
  held: 1,
  isOpened: false,
  openedAt: null,
  expiresOn: null,
  expiryKind: fields.expiresOn ? 'LABEL' : null,
  createdAt: '2026-12-01T12:00:00.000Z',
  size: null,
  portions: null,
  unitCost: null,
  ...fields,
});

const EGGS = [
  pack('later', { held: 12, expiresOn: JAN_20 }),
  pack('sooner', { held: 6, expiresOn: JAN_5 }),
];

const dollars = (amount: number) => ({ amount, currencyCode: 'USD' });

describe('what a package holds, in its stack’s own unit', () => {
  it.each([
    ['an opened one, the part its weight says', 500, 125, 1, 0.25],
    ['a closed one, whole', 500, 500, 1, 1],
    ['one emptied by weight, nothing', 500, 0, 1, 0],
    ['one nothing weighs, its own count', null, null, 3, 3],
    ['a stack’s stock left unweighed, what the stack holds', 500, null, 7, 7],
    ['one whose size is zero, its own count', 0, 125, 1, 1],
  ])('is, for %s', (_, size, remaining, otherwise, held) => {
    expect(packageHeld({ size, remaining, otherwise })).toBe(held);
  });
});

describe('a stack narrowed to one of its purchases', () => {
  /** A 1 lb bag and a 5 lb one, a quarter of a pound and all five left. */
  const BAGS = {
    quantity: 2,
    heldQuantity: 1.25,
    fullPackages: 1,
    netWeight: 1,
    remainingNetWeight: 5.25,
    portionsPerTrackingUnit: null,
    remainingPortions: null,
    activeBatchCount: 2,
  };
  /** Two cases of ten cans, one of them half used. */
  const CASES = {
    ...BAGS,
    heldQuantity: 1.5,
    netWeight: null,
    remainingNetWeight: null,
    portionsPerTrackingUnit: 10,
    remainingPortions: 15,
  };

  it.each([
    [
      'a bag by its own size, not the stack’s',
      BAGS,
      { quantity: 1, netWeight: 5, remainingNetWeight: 2.5 },
      { heldQuantity: 0.5, fullPackages: 0, netWeight: 5 },
    ],
    [
      'a bag that states no size by the stack’s',
      BAGS,
      { quantity: 1, netWeight: null, remainingNetWeight: 0.25 },
      { heldQuantity: 0.25, fullPackages: 0, netWeight: 1 },
    ],
    [
      'a half-used case as its own cans',
      CASES,
      { quantity: 0.5, netWeight: null, remainingNetWeight: null },
      { heldQuantity: 0.5, fullPackages: 0, remainingPortions: 5 },
    ],
    [
      'a half-used case of 24 by the cans it held',
      CASES,
      {
        quantity: 0.5,
        netWeight: null,
        remainingNetWeight: null,
        portionsPerTrackingUnit: 24,
      },
      { heldQuantity: 0.5, remainingPortions: 12 },
    ],
  ])('reads %s', (_purchase, stack, batch, holds) => {
    expect(
      narrowedTo(stack, { portionsPerTrackingUnit: null, ...batch }),
    ).toMatchObject({
      quantity: batch.quantity,
      remainingNetWeight: batch.remainingNetWeight,
      ...holds,
    });
  });
});

describe('a stack bought in packages of two sizes', () => {
  /** A carton of 12 eggs, used first, and one of 18. */
  const CARTONS = {
    quantity: 2,
    heldQuantity: 2,
    fullPackages: 2,
    netWeight: null,
    remainingNetWeight: null,
    portionsPerTrackingUnit: 12,
    remainingPortions: 30,
    activeBatchCount: 2,
  };
  const carton = (
    eggs: number,
    fields: Partial<StockPackage> & { quantity?: number } = {},
  ) => ({
    ...pack(`of-${eggs}`, {
      expiresOn: eggs === 12 ? JAN_5 : JAN_20,
      ...fields,
    }),
    status: 'ACTIVE' as const,
    quantity: fields.quantity ?? 1,
    netWeight: null,
    remainingNetWeight: null,
    portionsPerTrackingUnit: eggs,
  });
  const bought = [carton(12), carton(18)];
  const purchases = purchasesOf(CARTONS, bought);

  it('is read as its purchases, only where they come to what it holds', () => {
    expect(purchases).toMatchObject([
      { id: 'of-12', held: 1, portions: 12 },
      { id: 'of-18', held: 1, portions: 18 },
    ]);
    expect(purchasesOf(CARTONS, [carton(12)])).toBeNull();
    expect(
      purchasesOf({ ...CARTONS, remainingPortions: 24 }, bought),
    ).toBeNull();
    expect(areOneSize(CARTONS, purchases)).toBe(false);
  });

  it.each([
    ['a carton, of the one used first', 1, purchases, null, 1, 18],
    ['a carton and a third of the next', 4 / 3, purchases, null, 2 / 3, 12],
    ['a carton, its share where nothing says of which', 1, null, null, 1, 15],
    ['a carton of 6 more', -1, purchases, { pieces: 6, weight: null }, 3, 36],
  ])(
    'holds what is left after %s',
    (_change, drawn, from, each, held, pieces) => {
      const after = insideAfter(CARTONS, drawn, from, each);

      expect(after.held).toBeCloseTo(held);
      expect(after.pieces).toBeCloseTo(pieces);
    },
  );

  it('draws a share of its eggs from each carton in turn', () => {
    expect(insideAtShare(CARTONS, 27 / 30, purchases)).toMatchObject({
      held: 1.75,
      pieces: 27,
    });
  });

  it('counts the open carton by its own eggs, else the one opened next', () => {
    const opened = carton(18, { quantity: 0.5, isOpened: true });
    const halfUsed = { ...CARTONS, heldQuantity: 1.5, remainingPortions: 21 };

    expect(openPackagePieces(halfUsed, [carton(12), opened])).toBe(18);
    expect(openPackagePieces(CARTONS, bought)).toBe(12);
    expect(openPackagePieces(CARTONS, [])).toBeNull();
  });
});

describe('the packages a stack holds', () => {
  const POUND = { id: 'lb' };
  /** Purchases of `quantities`, of 5 lb a package unless stated. */
  const holding = (quantities: number[], netWeight: number | null = 5) =>
    quantities.map(quantity => ({
      quantity,
      netWeight,
      netWeightUnit: netWeight === null ? null : POUND,
      status: 'ACTIVE' as const,
    }));
  const usedUp = { ...holding([1], 2)[0]!, status: 'DEPLETED' as const };

  it.each([
    ['one half full', 0.5, 1, holding([0.5]), 1, 5],
    ['two part-used ones', 0.75, 2, holding([0.25, 0.5]), 2, 5],
    ['the ones in use, not one used up', 1, 1, [...holding([1]), usedUp], 1, 5],
    [
      'two sizes, which no one size says',
      2,
      2,
      [...holding([1]), ...holding([1], 2)],
      2,
      null,
    ],
    [
      'one that says no size beside one that does',
      2,
      2,
      [...holding([1]), ...holding([1], null)],
      2,
      null,
    ],
    ['one of a size the stack does not take', 0.5, 1, holding([0.5], 2), 1, 2],
    ['one purchase the device does not hold', 2, 1, [], 2, 5],
    ['a purchase of two the device does not hold', 2, 2, holding([1]), 2, null],
  ])(
    'counts %s',
    (_stack, quantity, activeBatchCount, batches, started, size) => {
      expect(
        packagesIn(
          { quantity, activeBatchCount, netWeight: 5, netWeightUnit: POUND },
          batches,
        ),
      ).toEqual({ started, size });
    },
  );
});

describe('the order packages are used in', () => {
  const listed = (
    batchNumber: number,
    fields: Partial<StockPackage> & {
      status?: 'ACTIVE' | 'DEPLETED' | 'WASTED';
    } = {},
  ) => ({
    ...pack(`b-${batchNumber}`, fields),
    batchNumber,
    status: fields.status ?? ('ACTIVE' as const),
  });

  it.each([
    [
      'an opened one before one that expires sooner',
      listed(1, { isOpened: true, expiresOn: JAN_20 }),
      listed(2, { expiresOn: JAN_5 }),
    ],
    [
      'the one that expires first, whatever its number',
      listed(2, { expiresOn: JAN_5 }),
      listed(1, { expiresOn: JAN_20 }),
    ],
    [
      'a dated one before one with no date',
      listed(2, { expiresOn: JAN_20 }),
      listed(1),
    ],
    [
      'the oldest of one date',
      listed(2, { createdAt: '2026-11-01T12:00:00.000Z' }),
      listed(1),
    ],
  ])('takes %s', (_, first, second) => {
    expect([second, first].sort(byUseOrder)).toEqual([first, second]);
  });

  it('puts the ones used up or thrown out after, oldest first', () => {
    const wasted = listed(1, { status: 'WASTED', expiresOn: JAN_5 });
    const used = listed(2, { status: 'DEPLETED', isOpened: true });
    const active = listed(3, { expiresOn: JAN_20 });

    expect([used, wasted, active].sort(byUseOrder)).toEqual([
      active,
      wasted,
      used,
    ]);
    expect(activeInUseOrder([used, wasted, active])).toEqual([active]);
  });
});

describe('drawing from packages', () => {
  it.each([
    ['part of the first', 4, [{ id: 'sooner', held: 2 }]],
    ['all of the first', 6, [{ id: 'sooner', held: 0 }]],
    [
      'the first and on into the next',
      8,
      [
        { id: 'sooner', held: 0 },
        { id: 'later', held: 10 },
      ],
    ],
    [
      'what is there when more is asked',
      30,
      [
        { id: 'sooner', held: 0 },
        { id: 'later', held: 0 },
      ],
    ],
    ['nothing for no amount', 0, []],
  ])('takes %s', (_, amount, left) => {
    expect(drawFrom(EGGS, amount)).toEqual(left);
  });

  it('takes from the opened milk, though the closed one is due sooner', () => {
    expect(
      drawFrom(
        [
          pack('closed', { expiresOn: '2030-01-08' }),
          pack('opened', { isOpened: true, expiresOn: '2030-01-10' }),
        ],
        0.25,
      ),
    ).toEqual([{ id: 'opened', held: 0.75 }]);
  });

  it.each([
    ['none of the only one', 0.333334, 0],
    ['a whole one of two', 1.333334, 1],
  ])('leaves %s once a third was taken three times', (_, held, left) => {
    expect(drawFrom([pack('cans', { held })], 0.333333)).toEqual([
      { id: 'cans', held: left },
    ]);
  });

  it('takes an amount of the contents from each at its own size', () => {
    const bags = [
      pack('half-kilo', { size: 500, expiresOn: JAN_5 }),
      pack('kilo', { size: 1000, expiresOn: JAN_20 }),
    ];

    expect(drawFrom(bags, 750, ({ size }) => size ?? 0)).toEqual([
      { id: 'half-kilo', held: 0 },
      { id: 'kilo', held: 0.75 },
    ]);
  });
});

describe('recounting packages', () => {
  it('draws the difference when less is counted', () => {
    expect(recountTo(EGGS, 10, { refills: true })).toEqual({
      left: [
        { id: 'sooner', held: 0 },
        { id: 'later', held: 10 },
      ],
      found: 0,
    });
  });

  it('finds the difference when more is counted, leaving whole ones as they are', () => {
    expect(recountTo(EGGS, 20, { refills: true })).toEqual({
      left: [],
      found: 2,
    });
  });

  it('fills a part-used package with the part of a count, and finds the whole ones', () => {
    const jars = [pack('part', { held: 0.25 }), pack('whole')];

    expect(recountTo(jars, 1.75, { refills: true })).toEqual({
      left: [{ id: 'part', held: 0.75 }],
      found: 0,
    });
    expect(recountTo(jars, 3, { refills: true })).toEqual({
      left: [{ id: 'part', held: 1 }],
      found: 1,
    });
    // Two thirds and a third more, each as typed, are a whole one.
    expect(
      recountTo([pack('part', { held: 0.666667 })], 0.999999, {
        refills: true,
      }).left,
    ).toEqual([{ id: 'part', held: 1 }]);
    const halves = [
      pack('a', { held: 0.5, size: 500 }),
      pack('b', { held: 0.5, size: 500 }),
    ];
    expect(recountTo(halves, 2, { refills: true })).toEqual({
      left: [],
      found: 1,
    });
    // By weight, 500 g more fills them, unless a package of 500 g is what came.
    const per = ({ size }: StockPackage) => size ?? 0;
    expect(recountTo(halves, 1000, { refills: true, per }).found).toBe(0);
    expect(recountTo(halves, 1000, { refills: true, per, whole: 500 })).toEqual(
      { left: [], found: 500 },
    );
  });

  const JARS = [
    pack('open', { held: 1.5, isOpened: true, expiresOn: JAN_20 }),
    pack('sealed', { held: 2, expiresOn: JAN_5 }),
  ];

  it.each([
    [
      'one gone, the open one of those bought with it',
      { full: 3, part: 0 },
      [{ id: 'open', held: 1 }],
      0,
    ],
    [
      'the open one emptier',
      { full: 3, part: 0.25 },
      [{ id: 'open', held: 1.25 }],
      0,
    ],
    [
      'one gone and the next one opened',
      { full: 2, part: 0.25 },
      [{ id: 'open', held: 0.25 }],
      0,
    ],
    [
      'every opened one gone, and one of the sealed opened',
      { full: 1, part: 0.5 },
      [
        { id: 'open', held: 0 },
        { id: 'sealed', held: 1.5 },
      ],
      0,
    ],
    ['one more, the open one as it was', { full: 4, part: 0.5 }, [], 1],
    [
      'none left',
      { full: 0, part: 0 },
      [
        { id: 'open', held: 0 },
        { id: 'sealed', held: 0 },
      ],
      0,
    ],
  ])('counts package by package: %s', (_count, counted, left, found) => {
    expect(recountEach(JARS, counted)).toEqual({ left, found });
  });

  it('finds the open one among those beyond the record, where none was open', () => {
    expect(recountEach([pack('jar')], { full: 2, part: 0.5 })).toEqual({
      left: [],
      found: 1.5,
    });
  });

  it('fills none where the stack is weighed, since 0.25 kg is no part of a package', () => {
    expect(
      recountTo([pack('loose', { held: 0.25 })], 1, { refills: false }),
    ).toEqual({ left: [], found: 0.75 });
  });
});

describe('the stack its packages make', () => {
  it('holds their sum under the earliest date', () => {
    expect(stackOf(EGGS)).toMatchObject({
      held: 18,
      quantity: 18,
      fullPackages: 18,
      expiresOn: JAN_5,
      expiryKind: 'LABEL',
    });
  });

  it('is empty and undated with none left', () => {
    expect(stackOf([])).toEqual({
      held: 0,
      quantity: 0,
      fullPackages: 0,
      remaining: 0,
      remainingPortions: 0,
      expiresOn: null,
      expiryKind: null,
      value: null,
    });
  });

  it('counts a part-used weighed package as one, and weighs each at its size', () => {
    expect(
      stackOf([
        pack('half', { held: 0.5, size: 500 }),
        pack('kilo', { size: 1000 }),
      ]),
    ).toMatchObject({
      held: 1.5,
      quantity: 2,
      fullPackages: 1,
      remaining: 1250,
    });
  });

  it('counts a portioned package exactly', () => {
    expect(
      stackOf([pack('case', { held: 0.9, size: 12, portions: 10 })]),
    ).toMatchObject({ quantity: 0.9, remainingPortions: 9 });
  });

  it('weighs nothing once one of them is unweighed', () => {
    expect(
      stackOf([pack('weighed', { size: 500 }), pack('unweighed')]).remaining,
    ).toBeNull();
  });

  it('trusts a label over a guess of the same date', () => {
    expect(
      stackOf([
        pack('guessed', {
          expiresOn: JAN_5,
          expiryKind: 'LONG_LIFE_ESTIMATE',
        }),
        pack('labelled', { expiresOn: JAN_5 }),
      ]).expiryKind,
    ).toBe('LABEL');
  });

  it.each([
    [
      'what the priced ones are worth',
      [
        pack('dear', { held: 2, unitCost: dollars(3) }),
        pack('cheap', { held: 4, unitCost: dollars(1) }),
        pack('unpriced', { held: 6 }),
      ],
      dollars(10),
    ],
    [
      'nothing in two currencies',
      [
        pack('dollars', { unitCost: dollars(3) }),
        pack('euros', { unitCost: { amount: 3, currencyCode: 'EUR' } }),
      ],
      null,
    ],
  ])('is worth %s', (_, packages, value) => {
    expect(stackOf(packages).value).toEqual(value);
  });
});
