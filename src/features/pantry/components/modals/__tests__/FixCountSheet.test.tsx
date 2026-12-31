import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { counted } from '#/test-utils/countedEvents';
import { saidRecorded, tapFix } from '#/test-utils/stockMessages';
import { Text } from '#components/atoms/Text';
import { kitTestIDs } from '#components/testIDs';
import { PART_LEVELS } from '#domain/partLevels';
import { usePantryItem } from '#entities/pantryItem/pantryItemData';
import { AdjustPantryItemQuantityDocument } from '#features/pantry/graphql/pantry.generated';
import { formatAmountLeft } from '#features/pantry/hooks/usePantryItemTransformation';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { translateIn } from '#i18n';
import { openFixCount } from '#store/accessors';
import { todayKey } from '#utils/dateUtils';
import { FixCountSheet } from '../FixCountSheet';

const t = translateIn('pantry');

/** The stack's amount as its page shows it, under the count of it. */
function CountedStack() {
  const stack = usePantryItem('stack');
  return (
    <>
      <Text>{`now ${stack ? formatAmountLeft(stack, 'METRIC') : 'none'}`}</Text>
      <FixCountSheet />
    </>
  );
}

/** Fix the count, opened on `stack`, by someone who keeps prices. */
const openOn = (stack: Omit<PantryItemSeed, 'id'>) => {
  // Queued, unanswered: the stack reads as the phone counts it.
  const server = new EdgeServer().answers(AdjustPantryItemQuantityDocument, {
    adjustPantryItemQuantity: null,
  });
  renderOnDevice(<CountedStack />, {
    seed: [
      anAccount({ pricesOn: true }),
      aPantry({ id: 'P1', items: [aPantryItem({ id: 'stack', ...stack })] }),
    ],
    link: server.link,
  });
  act(() => {
    openFixCount('stack');
  });
  return server;
};

const field = () => screen.getByTestId(pantryTestIDs.countAmount);
const type = (amount: string) => () => fireEvent.changeText(field(), amount);
const press = (id: string) => () => fireEvent.press(screen.getByTestId(id));
const setLevel = (level: number) =>
  press(pantryTestIDs.packageLevelMark(PART_LEVELS.indexOf(level)));
const justBought = press(pantryTestIDs.countJustBought);
const alreadyHere = press(pantryTestIDs.countAlreadyHere);
const paid = (price: string) => () =>
  fireEvent.changeText(screen.getByTestId(pantryTestIDs.countPrice), price);

const save = () =>
  userEvent.setup().press(screen.getByTestId(pantryTestIDs.countSave));

/** What the server was asked to record. */
const sent = (server: EdgeServer) =>
  server
    .requestsFor(AdjustPantryItemQuantityDocument)
    .map(({ input }) => input);

const inUnit = (value: number, symbol: string) => ({
  value,
  unit: { id: `unit-${symbol}` },
});

const packages = (fullPackages: number, left: number, symbol: string) => ({
  packages: { fullPackages, openPackage: inUnit(left, symbol) },
});

const CANS = { quantity: 3, unit: { symbol: 'can' }, expiresOn: '2030-01-05' };
/** Jars, `held` of them, one part-used where that is not whole. */
const jars = (held: number) => ({
  quantity: held,
  fullPackages: Math.floor(held),
  unit: { symbol: 'jar' },
});

const namesNoDate = () =>
  expect(screen.queryByText(t('stockCount.joinsRest'))).toBeNull();

beforeEach(() => jest.clearAllMocks());

it.each<{
  what: string;
  of: Omit<PantryItemSeed, 'id'>;
  opensOn: string;
  change: readonly (() => void)[];
  more?: string;
  sends: object;
  reads: string;
  says: string;
}>([
  {
    what: 'one jar fewer, the open one as it was',
    of: jars(2.5),
    opensOn: '2 1/2',
    change: [type('1 1/2')],
    sends: packages(1, 0.5, 'jar'),
    reads: '1 1/2 jars',
    says: 'Counted 1 jar less',
  },
  {
    what: 'the open one finished, the others as they were',
    of: jars(2.5),
    opensOn: '2 1/2',
    change: [setLevel(0)],
    sends: packages(2, 0, 'jar'),
    reads: '2 jars',
    says: 'Counted 1/2 jar less',
  },
  {
    what: 'the open one emptier than recorded',
    of: jars(2),
    opensOn: '2',
    change: [setLevel(1 / 2)],
    sends: packages(1, 0.5, 'jar'),
    reads: '1 1/2 jars',
    says: 'Counted 1/2 jar less',
  },
  {
    what: 'the open one fuller than recorded, which is nothing more',
    of: jars(1.25),
    opensOn: '1 1/4',
    change: [setLevel(1 / 2)],
    sends: packages(1, 0.5, 'jar'),
    reads: '1 1/2 jars',
    says: 'Counted 1/4 jar more',
  },
  {
    what: 'loose rice as one amount',
    of: { quantity: 500, unit: { symbol: 'g', type: 'WEIGHT' } },
    opensOn: '500',
    change: [type('450')],
    sends: { quantity: inUnit(450, 'g') },
    reads: '450 g',
    says: 'Counted 50 g less',
  },
  {
    what: 'two part-used jars as one amount',
    of: {
      ...jars(0.75),
      batches: [
        aPantryItemBatch({ id: 'b1', quantity: 0.25 }),
        aPantryItemBatch({ id: 'b2', quantity: 0.5 }),
      ],
    },
    opensOn: '3/4',
    // More of what has no date first, which is said without one.
    change: [type('1'), namesNoDate, type('1/2')],
    sends: { quantity: inUnit(0.5, 'jar') },
    reads: '1/2 jar',
    says: 'Counted 1/4 jar less',
  },
  {
    what: 'two more at the back of the cupboard, with the rest',
    of: CANS,
    opensOn: '3',
    // Said to be bought at first, with a price that is none.
    change: [type('5'), justBought, paid('4.50x'), alreadyHere],
    more: '2 cans',
    sends: { ...packages(5, 0, 'can'), found: { isCombined: true } },
    reads: '5 cans',
    says: 'Counted 2 cans more · Expires Jan 5, 2030 with the rest',
  },
  {
    what: 'two of what was used up, with no date',
    of: { ...CANS, quantity: 0, expiresOn: null },
    opensOn: '0',
    change: [type('2')],
    more: '2 cans',
    sends: { ...packages(2, 0, 'can'), found: { separate: {} } },
    reads: '2 cans',
    says: 'Counted 2 cans more',
  },
  {
    what: 'a dozen and a half eggs, read in dozens',
    of: {
      quantity: 12,
      unit: { symbol: 'pc' },
      displayUnit: { symbol: 'dozen', of: 'pc', factor: 12 },
    },
    opensOn: '1',
    change: [type('1 1/2')],
    more: '6 pc',
    sends: { ...packages(18, 0, 'pc'), found: { isCombined: true } },
    reads: '1 1/2 dozen',
    says: 'Counted 6 pc more',
  },
  {
    what: 'whole eggs where the slider would split one',
    of: {
      quantity: 12,
      unit: { symbol: 'pc' },
      displayUnit: { symbol: 'dozen', of: 'pc', factor: 12 },
      isWholePortionsOnly: true,
    },
    opensOn: '1',
    change: [
      () =>
        fireEvent(
          screen.getByTestId(pantryTestIDs.packageLevel),
          'accessibilityAction',
          { nativeEvent: { actionName: 'decrement' } },
        ),
    ],
    sends: packages(11, 0, 'pc'),
    reads: '11 pc',
    says: 'Counted 1 pc less',
  },
  {
    what: 'the eggs left in the open carton',
    of: {
      quantity: 2,
      unit: { symbol: 'carton' },
      portionUnit: 'pc',
      portionsPerTrackingUnit: 12,
    },
    opensOn: '2',
    change: [
      () =>
        fireEvent.changeText(screen.getByTestId(pantryTestIDs.countLeft), '5'),
    ],
    sends: packages(1, 5, 'pc'),
    reads: '17 pc',
    says: 'Counted 7 pc less',
  },
])(
  'counts $what',
  async ({ of, opensOn, change, more, sends, reads, says }) => {
    const server = openOn(of);
    expect(field()).toHaveProp('value', opensOn);

    for (const step of change) step();
    expect(screen.queryByTestId(pantryTestIDs.countAlreadyHere) !== null).toBe(
      more !== undefined,
    );
    if (more) {
      expect(
        screen.getByText(t('stockCount.more', { amount: more })),
      ).toBeOnTheScreen();
    }
    await save();
    await server.receives(AdjustPantryItemQuantityDocument);

    expect(sent(server)).toEqual([
      { id: 'stack', reason: 'Count', version: 1, ...sends },
    ]);
    expect(screen.getByText(`now ${reads}`)).toBeVisible();
    expect(screen.queryByTestId(pantryTestIDs.countSave)).toBeNull();
    expect(saidRecorded()).toEqual([`Item stack: ${reads} | ${says}`]);
  },
);

it.each<{
  what: string;
  of: Omit<PantryItemSeed, 'id'>;
  change: readonly (() => void)[];
  counts: object;
  newStock?: object;
  reads: string;
  says: string;
}>([
  {
    what: 'where the record was right',
    of: CANS,
    change: [type('5'), justBought],
    counts: packages(5, 0, 'can'),
    reads: '5 cans',
    says: 'Bought 2 cans',
  },
  {
    what: 'at the price paid',
    of: CANS,
    change: [type('5'), justBought, paid('4.50')],
    counts: packages(5, 0, 'can'),
    newStock: { totalPrice: { amount: '4.5', currencyCode: 'USD' } },
    reads: '5 cans',
    says: 'Bought 2 cans',
  },
  {
    what: 'with one of them open',
    of: jars(2),
    change: [type('4'), setLevel(1 / 2), justBought],
    counts: packages(3, 0.5, 'jar'),
    reads: '3 1/2 jars',
    says: 'Bought 2 jars',
  },
  {
    what: 'by its weight',
    of: { quantity: 500, unit: { symbol: 'g', type: 'WEIGHT' } },
    change: [type('750'), justBought],
    counts: { quantity: inUnit(750, 'g') },
    reads: '750 g',
    says: 'Bought 250 g',
  },
])(
  'records what was just bought with the count, $what',
  async ({ of, change, counts, newStock, reads, says }) => {
    const server = openOn(of);

    for (const step of change) step();
    await save();
    await server.receives(AdjustPantryItemQuantityDocument);

    expect(sent(server)).toEqual([
      {
        id: 'stack',
        reason: 'Count',
        version: 1,
        ...counts,
        found: { newStock: { today: todayKey(), ...newStock } },
      },
    ]);
    expect(screen.getByText(`now ${reads}`)).toBeVisible();
    expect(saidRecorded()).toEqual([
      expect.stringContaining(`Item stack: ${reads} | ${says}`),
    ]);
    expect(counted('stock_counted')).toEqual([
      { where: 'item', went: 'up', extra: 'bought' },
    ]);
  },
);

it('dates stock found beyond the record where the person gives a date', async () => {
  const server = openOn(CANS);

  type('5')();
  expect(screen.getByText(t('stockCount.joinsRest'))).toBeOnTheScreen();
  fireEvent.press(screen.getByText(/Jan 5/));
  press(
    `${kitTestIDs.datePickerCalendar(
      pantryTestIDs.countExtraDate,
    )}.day_2030-01-20`,
  )();
  expect(screen.getByText(t('stockCount.ownDate'))).toBeOnTheScreen();
  await save();
  await server.receives(AdjustPantryItemQuantityDocument);

  expect(sent(server)).toEqual([
    expect.objectContaining({
      found: { separate: { expiresOn: '2030-01-20' } },
    }),
  ]);
});

it('sends the note given as why', async () => {
  const server = openOn(CANS);

  type('2')();
  press(pantryTestIDs.countNote)();
  fireEvent.changeText(
    screen.getByTestId(pantryTestIDs.countNote),
    'Dropped one',
  );
  await save();
  await server.receives(AdjustPantryItemQuantityDocument);

  expect(sent(server)).toEqual([
    expect.objectContaining({ reason: 'Dropped one' }),
  ]);
});

it('opens again on the amount after, from the message a change gave', async () => {
  const server = openOn(CANS);
  type('2')();
  await save();
  await server.receives(AdjustPantryItemQuantityDocument);

  tapFix();

  expect(field()).toHaveProp('value', '2');
});

it.each([
  { typed: '', of: CANS, error: () => t('errors.invalidQuantity') },
  {
    typed: '2 1/2',
    of: { quantity: 3, unit: { symbol: 'pc' }, isWholePortionsOnly: true },
    error: () => t('errors.countedWhole'),
  },
])(
  'records nothing where nothing was changed, and refuses what is no amount: "$typed" $of.unit.symbol',
  async ({ typed, of, error }) => {
    const server = openOn(of);

    type(typed)();
    await save();
    expect(screen.getByText(error())).toBeVisible();

    type('3')();
    await save();
    expect(screen.queryByTestId(pantryTestIDs.countSave)).toBeNull();
    expect(sent(server)).toEqual([]);
  },
);
