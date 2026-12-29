import { DOZEN } from '#/test-utils/builders/measuringUnits';
import { EMPTY_LEVEL, FULL_LEVEL, PART_LEVELS } from '#domain/partLevels';
import { isJudgedByEye, openPackageOf, packageReached } from '../openPackage';

type Stack = Parameters<typeof openPackageOf>[0];

/** One unopened jar that says no size, unless said; one open at most. */
const aStack = ({ held = 1, ...over }: Partial<Stack> = {}): Stack => ({
  holdsPortions: false,
  held,
  fullPackages: 1,
  started: Math.ceil(held),
  size: null,
  ...over,
});
const openIn = (over: Partial<Stack> = {}) => openPackageOf(aStack(over))!;

/** The level a package `fraction` full is at. */
const at = (fraction: number) => PART_LEVELS.indexOf(fraction);

/** Three 5 lb bags, a quarter left in the open one. */
const BAGS = { held: 2.25, fullPackages: 2, size: { value: 5, step: 0.25 } };

it.each<[string, Partial<Stack>]>([
  ['a case of ten cans', { holdsPortions: true }],
  ['two part-used bags', { held: 1.3, fullPackages: 0 }],
  [
    'two part-used bags that make less than one',
    { held: 0.75, fullPackages: 0, started: 2 },
  ],
  ['three bags holding what two do', { held: 2, fullPackages: 2, started: 3 }],
  ['an empty jar', { held: 0, fullPackages: 0 }],
])('judges no level for %s', (_stack, over) => {
  expect(openPackageOf(aStack(over))).toBeNull();
});

it.each<[string, Partial<Parameters<typeof isJudgedByEye>[0]>, boolean]>([
  [
    'jars',
    { unit: { type: 'COUNT', isContainer: true }, heldQuantity: 3 },
    true,
  ],
  ['one avocado', { heldQuantity: 1 }, true],
  ['an avocado and a half', { heldQuantity: 1.5 }, true],
  ['two packs of whey, counted as pieces', { netWeight: 907 }, true],
  ['a dozen eggs', { heldQuantity: 12 }, false],
  ['eggs shown by the dozen', { netWeight: 57, displayUnit: DOZEN }, false],
  ['an avocado used up', { heldQuantity: 0 }, false],
  [
    'a gram of rice',
    { unit: { type: 'WEIGHT', isContainer: false }, heldQuantity: 1 },
    false,
  ],
])('says whether %s can be judged by eye', (_stack, over, expected) => {
  expect(
    isJudgedByEye({
      unit: { type: 'COUNT', isContainer: false },
      heldQuantity: 2,
      netWeight: null,
      displayUnit: null,
      ...over,
    }),
  ).toBe(expected);
});

it.each<[string, Partial<Stack>, { level: number; others: number }]>([
  ['an unopened jar', {}, { level: FULL_LEVEL, others: 0 }],
  [
    'three jars, none open',
    { held: 3, fullPackages: 3 },
    { level: FULL_LEVEL, others: 2 },
  ],
  ['three bags, one open', BAGS, { level: at(1 / 4), others: 2 }],
  [
    'a jar nine tenths full',
    { held: 0.9, fullPackages: 0 },
    { level: at(7 / 8), others: 0 },
  ],
])('starts %s where it is recorded', (_stack, over, expected) => {
  expect(openIn(over)).toMatchObject(expected);
});

it('takes a use from the open package first, then from the next one', () => {
  const bags = openIn(BAGS);

  // An eighth of a bag comes off the open one, a whole bag ends in the next.
  expect(packageReached(bags, 0.125, 'packages')).toMatchObject({
    level: at(1 / 8),
    max: at(1 / 4),
    open: { others: 2 },
  });
  const next = packageReached(bags, 1, 'packages');
  expect(next).toMatchObject({
    level: at(1 / 4),
    max: at(7 / 8),
    open: { others: 1 },
  });
  expect(next.takenAt(at(1 / 2))).toBe(0.75);

  // The same in pounds.
  const inPounds = packageReached(bags, 5, 'contents');
  expect(inPounds.level).toBe(at(1 / 4));
  expect(inPounds.takenAt(at(1 / 2))).toBe(3.75);
});

it.each([
  ['jars', null, 'packages', 0.188],
  ['quarter-pound tubs', { value: 0.25, step: 0.01 }, 'contents', 0.047],
] as const)(
  'empties an open one of three %s by an amount rounded to three places',
  (_packages, size, unit, taken) => {
    const open = openIn({ held: 2.1875, fullPackages: 2, size });

    expect(packageReached(open, taken, unit)).toMatchObject({
      level: EMPTY_LEVEL,
      open: { others: 2 },
    });
  },
);
