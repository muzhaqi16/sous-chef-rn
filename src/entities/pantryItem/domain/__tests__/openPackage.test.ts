import {
  EMPTY_LEVEL,
  FULL_LEVEL,
  openPackageOf,
  packageReached,
  PACKAGE_LEVELS,
  stackAtLevel,
} from '../openPackage';

type Stack = Parameters<typeof openPackageOf>[0];

/** One unopened jar that says no size, unless said; one open at most. */
const aStack = ({ held = 1, ...over }: Partial<Stack> = {}): Stack => ({
  isContainer: true,
  holdsPortions: false,
  held,
  fullPackages: 1,
  started: Math.ceil(held),
  size: null,
  ...over,
});
const openIn = (over: Partial<Stack> = {}) => openPackageOf(aStack(over))!;

/** The level a package `fraction` full is at. */
const at = (fraction: number) => PACKAGE_LEVELS.indexOf(fraction);

/** Three 5 lb bags, a quarter left in the open one. */
const BAGS = { held: 2.25, fullPackages: 2, size: { value: 5, step: 0.25 } };

it.each<[string, Partial<Stack>]>([
  ['a dozen eggs', { isContainer: false, held: 12, fullPackages: 12 }],
  ['500 g of loose rice', { isContainer: false, held: 500, fullPackages: 500 }],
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

it.each<
  [
    string,
    Partial<Stack>,
    number,
    { packages: number; contents: number | null },
  ]
>([
  ['half a jar', {}, at(1 / 2), { packages: 0.5, contents: null }],
  [
    'half of one of three jars',
    { held: 3, fullPackages: 3 },
    at(1 / 2),
    { packages: 2.5, contents: null },
  ],
  [
    'a third of a 500 g bag, to the gram',
    { size: { value: 500, step: 1 } },
    at(1 / 3),
    { packages: 1, contents: 167 },
  ],
  [
    'seven eighths of a 2 fl oz bottle, between two half ounces',
    { size: { value: 2, step: 0.5 } },
    at(7 / 8),
    { packages: 1, contents: 1.75 },
  ],
  [
    'an eighth of the same bottle, a fifth full',
    { held: 0.2, fullPackages: 0, size: { value: 2, step: 0.5 } },
    at(1 / 8),
    { packages: 1, contents: 0.25 },
  ],
  ['half of the open bag', BAGS, at(1 / 2), { packages: 3, contents: 12.5 }],
  ['the open bag empty', BAGS, EMPTY_LEVEL, { packages: 2, contents: 10 }],
])('counts %s', (_found, over, level, expected) => {
  expect(stackAtLevel(openIn(over), level)).toEqual(expected);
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
