import { UNITS } from '#/test-utils/builders/measuringUnits';
import { matchesOnPhone, type PhonePantry } from '../cookReview';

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

/** Each line's stack, whether it covers the line, and what is suggested. */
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
  }).map(match => [
    match.matchedStackId,
    match.isAvailable,
    match.suggestedQuantity,
    match.suggestedUnit?.id ?? null,
  ]);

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
