import { UNITS } from '#/test-utils/builders/measuringUnits';
import type { Amount } from '#domain/measure';
import {
  coversAlone,
  firstDrawn,
  matchesOnPhone,
  placeOf,
  sharesOf,
  stacksToPick,
  type LinePlace,
  type PhonePantry,
} from '../cookReview';

type Stack = PhonePantry['stacks'][number];
type Line = Parameters<typeof matchesOnPhone>[0][number];

const PIECE = { id: 'pc', symbol: 'pc', name: 'piece' };
const GRAM = { id: 'g', symbol: 'g', name: 'gram' };
const CUP = { id: 'cup', symbol: 'cup', name: 'cup' };

const line = (
  name: string,
  quantity: number | null,
  unit: Line['unit'],
): Line => ({ id: `line-${name}`, name, quantity, unit, item: null });

const stack = (
  id: string,
  name: string,
  heldQuantity: number,
  unitId: string,
  over: Partial<Stack> = {},
): Stack => ({
  id,
  itemId: `item-${id}`,
  name,
  heldQuantity,
  unitId,
  remaining: null,
  remainingPortions: null,
  portionUnitId: null,
  expiresOn: null,
  createdAt: '2026-12-01T12:00:00.000Z',
  ...over,
});

/** Each line's stack, whether it covers the line, and what the line needs. */
const matched = (
  lines: Line[],
  stacks: Stack[],
  { scale = 1, opened = [] }: { scale?: number; opened?: string[] } = {},
) =>
  matchesOnPhone(lines, scale, {
    stacks,
    opened: new Set(opened),
    units: UNITS,
    piece: PIECE,
  }).map(({ stacks: serving, needed, isCovered }) => {
    const drawn = firstDrawn(serving);
    return [
      drawn?.id ?? null,
      coversAlone(isCovered, drawn, needed),
      needed?.quantity ?? null,
      needed?.unitId ?? null,
    ];
  });

describe('a recipe matched on the phone', () => {
  it.each<[string, Line, Stack[], unknown[]]>([
    [
      'finds a food by its name, whatever its case',
      line('basmati rice', 300, GRAM),
      [
        stack('oil', 'Rice oil', 1, 'pc'),
        stack('rice', 'Basmati Rice', 1, 'kg'),
      ],
      ['rice', true, 300, 'g'],
    ],
    [
      'counts an amount with no unit in pieces',
      line('eggs', 3, null),
      [stack('eggs', 'Eggs', 12, 'pc')],
      ['eggs', true, 3, 'pc'],
    ],
    [
      'does not cover more than a stack holds',
      line('rice', 300, GRAM),
      [stack('rice', 'Rice', 200, 'g')],
      ['rice', false, 300, 'g'],
    ],
    [
      'cannot say that cups are covered by grams',
      line('flour', 2, CUP),
      [stack('flour', 'Flour', 900, 'g')],
      ['flour', false, 2, 'cup'],
    ],
    [
      'proposes a stack for a line that states no amount',
      line('salt', null, null),
      [stack('salt', 'Salt', 1, 'kg')],
      ['salt', true, null, null],
    ],
    [
      'has no stack for a food not held',
      line('basil', 1, PIECE),
      [stack('salt', 'Salt', 1, 'kg')],
      [null, false, 1, 'pc'],
    ],
  ])('%s', (_does, wanted, stacks, expected) => {
    expect(matched([wanted], stacks)).toEqual([expected]);
  });

  it('proposes the opened stack, then the one that expires first', () => {
    const milk = [
      stack('undated', 'Milk', 1, 'pc'),
      stack('later', 'Milk', 1, 'pc', { expiresOn: '2027-01-20' }),
      stack('sooner', 'Milk', 1, 'pc', { expiresOn: '2027-01-02' }),
    ];
    const first = (opened: string[]) =>
      matched([line('milk', 1, PIECE)], milk, { opened })[0]?.[0];

    expect(first([])).toBe('sooner');
    expect(first(['undated'])).toBe('undated');
  });

  it('scales each amount to the servings, and leaves a line what the lines before it left', () => {
    expect(
      matched(
        [line('butter', 100, GRAM), line('Butter', 100, GRAM)],
        [stack('butter', 'Butter', 0.3, 'kg')],
        { scale: 2 },
      ),
    ).toEqual([
      ['butter', true, 200, 'g'],
      ['butter', false, 200, 'g'],
    ]);

    // One stack taken whole leaves the next line the other.
    expect(
      matched(
        [line('flour', 200, GRAM), line('Flour', 50, GRAM)],
        [
          stack('bag', 'Flour', 1, 'kg'),
          stack('tin', 'Flour', 200, 'g', { expiresOn: '2027-01-02' }),
        ],
      ),
    ).toEqual([
      ['tin', true, 200, 'g'],
      ['bag', true, 50, 'g'],
    ]);

    // A loaf no scale weighs may still serve; bread used up does not.
    expect(
      matched(
        [line('bread', 100, GRAM), line('Bread', 100, GRAM)],
        [
          stack('loaf', 'Bread', 1, 'pc'),
          stack('sliced', 'Bread', 100, 'g', { expiresOn: '2027-01-02' }),
        ],
      ),
    ).toEqual([
      ['sliced', true, 100, 'g'],
      ['loaf', false, 100, 'g'],
    ]);

    // 1 - 5/6 is a hair under the sixth it stands for.
    expect(
      matched(
        [line('eggs', 5, PIECE), line('Eggs', 1, PIECE)],
        [stack('eggs', 'Eggs', 6, 'pc')],
      ),
    ).toEqual([
      ['eggs', true, 5, 'pc'],
      ['eggs', true, 1, 'pc'],
    ]);
  });
});

describe('where the cook sheet shows a line', () => {
  const grams = (quantity: number): Amount => ({ quantity, unitId: 'g' });

  it.each<
    [
      string,
      LinePlace,
      {
        needed?: Amount | null;
        /** What each stack holds in the line's unit, in draw order. */
        held: (Amount | null)[];
        /** What the server estimates each takes of its stack. */
        estimated?: Amount;
        isOptional?: boolean;
        isUntrackedBasic?: boolean;
      },
    ]
  >([
    ['a stack that holds enough', 'ready', { held: [grams(500)] }],
    ['a stack that holds too little', 'ready', { held: [grams(50)] }],
    [
      'a measured stack behind one its unit cannot measure',
      'ready',
      { held: [null, grams(500)] },
    ],
    ['no stack', 'look', { held: [] }],
    ['a stack its unit cannot measure', 'look', { held: [null] }],
    [
      'an estimate where its unit cannot measure the stack',
      'ready',
      { held: [null], estimated: { quantity: 0.5, unitId: 'jar' } },
    ],
    ['no amount stated', 'aside', { needed: null, held: [grams(500)] }],
    ['an optional line', 'aside', { held: [], isOptional: true }],
    ['a basic nobody tracks', 'aside', { held: [], isUntrackedBasic: true }],
  ])('%s: %s', (_line, place, row) => {
    const { needed = grams(300), held, estimated = null, ...rest } = row;
    const { isOptional = false, isUntrackedBasic = false } = rest;

    expect(
      placeOf(
        { needed, isUntrackedBasic },
        { isOptional },
        firstDrawn(held.map(amount => ({ held: amount, estimated }))),
      ),
    ).toBe(place);
  });

  it.each([
    ['a sealed jar', 1, 1, { little: 0.1, quarter: 0.25, half: 0.5, all: 1 }],
    ['a jar with 0.3 left', 0.3, 0, { little: 0.1, quarter: 0.25, all: 0.3 }],
    [
      'an opened jar beside a sealed one',
      1.5,
      1,
      { little: 0.1, quarter: 0.25, opened: 0.5 },
    ],
    [
      'three sealed jars',
      3,
      3,
      { little: 0.1, quarter: 0.25, half: 0.5, one: 1 },
    ],
  ])('offers shares of %s', (_jar, heldQuantity, fullPackages, shares) => {
    expect(
      Object.fromEntries(
        sharesOf({ heldQuantity, fullPackages }).map(({ share, quantity }) => [
          share,
          quantity,
        ]),
      ),
    ).toEqual(shares);
  });
});

describe('the pantry items to pick for a line', () => {
  it.each([
    [
      'matched, then alike by a word, then the rest, each by name',
      'coconut milk',
      ['Whole Milk', 'Rice', 'Coconuts', 'Eggs', 'Kokosmilch'],
      ['Kokosmilch'],
      ['Kokosmilch', 'Coconuts', 'Whole Milk', 'Eggs', 'Rice'],
    ],
    [
      'no likeness in a short word',
      'cream of tartar',
      ['Tin of beans', 'Sour Cream'],
      [],
      ['Sour Cream', 'Tin of beans'],
    ],
    ['no item used up', 'rice', ['Rice (empty)', 'Oats'], [], ['Oats']],
  ])('%s', (_order, name, held, serving, picks) => {
    const stacks = held.map(item => ({
      id: item,
      name: item,
      heldQuantity: item.endsWith('(empty)') ? 0 : 1,
    }));

    expect(
      stacksToPick(stacks, {
        ingredient: { name },
        options: serving.map(id => ({ stack: { id } })),
      }).map(({ id }) => id),
    ).toEqual(picks);
  });
});
