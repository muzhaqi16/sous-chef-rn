import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
  within,
} from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import { aHome } from '#/test-utils/builders/home';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  queueDrained,
  renderOnDevice,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import { counted } from '#/test-utils/countedEvents';
import { Text as AppText } from '#components/atoms/Text';
import { EMPTY_LEVEL, FULL_LEVEL, PART_LEVELS } from '#domain/partLevels';
import type { StockDoubtReason } from '#entities/pantryItem/domain/stockCheck';
import { UpdatePantryItemDocument } from '#features/pantry/graphql/pantry.generated';
import { saidRecorded } from '#/test-utils/stockMessages';
import { translateIn } from '#i18n';
import { useChangesNotSaved } from '#features/profile/hooks/useChangesNotSaved';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { todayKey } from '#utils/dateUtils';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { addDaysToKey } from '#domain/dateKey';
import {
  RecordPantryStockCheckDocument,
  StockCheckOfStacksDocument,
  StockToConfirmDocument,
} from '../../hooks/useStockCheck.generated';
import type { GivenAnswer } from '#features/pantry/domain/stockCheck';
import { pantryTestIDs } from '../../testIDs';
import { StockCheckSheet } from '../StockCheckSheet';

const t = translateIn('pantry');

/** A stack the server doubts, for `reasons`, last confirmed a while ago. */
const doubted = (
  { id, version = 1 }: PantryItemSeed,
  reasons: StockDoubtReason[] = [],
) => ({
  id,
  version,
  stockConfidence: {
    level: 'LOW' as const,
    reasons,
    lastConfirmedAt: '2026-11-01T09:00:00.000Z',
  },
});

/** The kitchen, the selected pantry of its home, holding `stacks`. */
const kitchen = (...stacks: readonly PantryItemSeed[]) => [
  anAccount(),
  aHome({ id: 'h1', pantries: ['P1'] }),
  aPantry({ id: 'P1', name: 'Kitchen', selected: true, items: stacks }),
];

/** A server that names `stacks` for the kitchen's check. */
const naming = (...stacks: readonly ReturnType<typeof doubted>[]) =>
  new EdgeServer().answers(StockToConfirmDocument, {
    pantry: { id: 'P1', version: 1, stockToConfirm: [...stacks] },
  });

/** The server's answer to the kitchen's check, refusing the rows given. */
const refusing = (
  ...refused: readonly {
    id: string;
    code: 'VALIDATION_FAILED' | 'VERSION_CONFLICT';
  }[]
): AnswerOf<typeof RecordPantryStockCheckDocument> => ({
  recordPantryStockCheck: {
    __typename: 'RecordPantryStockCheckPayload',
    pantry: {
      id: 'P1',
      homeId: 'h1',
      name: 'Kitchen',
      description: null,
      isDefault: false,
      version: 1,
      stockToConfirm: [],
    },
    results: refused.map(({ id, code }) => ({
      pantryItemId: id,
      didSucceed: false,
      failure: { code, issues: [] },
      pantryItem: null,
    })),
  },
});

/** The sheet over the kitchen holding `stacks`, its check asked of `server`. */
const openCheck = async (
  server: EdgeServer,
  stacks: readonly PantryItemSeed[],
  props: Partial<React.ComponentProps<typeof StockCheckSheet>> = {},
) => {
  renderOnDevice(<StockCheckSheet visible onDismiss={jest.fn()} {...props} />, {
    seed: kitchen(...stacks),
    link: server.link,
    // What an answer opens slides to the height it measures.
    layout: { x: 0, y: 0, width: 350, height: 120 },
  });
  await server.answered(StockToConfirmDocument);
};

const pick = (id: string, answer: GivenAnswer) =>
  fireEvent.press(
    screen.getByTestId(pantryTestIDs.stockCheckAnswer(id, answer)),
  );

const save = () =>
  fireEvent.press(screen.getByTestId(pantryTestIDs.stockCheckSave));

const rowOf = (id: string) =>
  within(screen.getByTestId(pantryTestIDs.stockCheckRow(id)));

/** Opens a row's count, on what is recorded. */
const recount = (id: string) => {
  pick(id, 'STILL_HAVE');
  pick(id, 'SOME_LEFT');
};

/** Opens a row's count and sets how many there are. */
const countAs = (id: string, amount: string) => {
  recount(id);
  fireEvent.changeText(
    rowOf(id).getByTestId(pantryTestIDs.countAmount),
    amount,
  );
};

const answerOf = (id: string, answer: GivenAnswer) =>
  screen.queryByTestId(pantryTestIDs.stockCheckAnswer(id, answer));

const eggs = aPantryItem({ id: 'eggs', name: 'Eggs', version: 4, quantity: 2 });
const milk = aPantryItem({ id: 'milk', name: 'Milk', version: 7, quantity: 2 });

/** Yogurt past its date, which Still good moves on by four days. */
const yogurt = aPantryItem({
  id: 'yogurt',
  name: 'Yogurt',
  version: 2,
  expiresOn: addDaysToKey(todayKey(), -1),
  stillGoodStepDays: 4,
  stillGoodKind: 'PERISHABLE_ESTIMATE',
});

beforeEach(() => {
  jest.clearAllMocks();
});

it('answers a row near or past its date as frozen: recorded as held and moved, in one request', async () => {
  const beef = aPantryItem({
    id: 'beef',
    name: 'Beef',
    version: 3,
    expiresOn: addDaysToKey(todayKey(), 2),
    expiryKind: 'PERISHABLE_ESTIMATE',
    ifFrozenExpiresOn: addDaysToKey(todayKey(), 90),
    ifFrozenExpiryKind: 'PERISHABLE_ESTIMATE',
  });
  const peas = aPantryItem({
    ...yogurt,
    id: 'peas',
    name: 'Peas',
    storageState: 'FROZEN',
  });
  const stacks = [beef, yogurt, peas, eggs];
  const server = naming(...stacks.map(stack => doubted(stack)))
    .answers(RecordPantryStockCheckDocument, refusing())
    .answers(UpdatePantryItemDocument, { updatePantryItem: null });
  await openCheck(server, stacks);
  expect(
    stacks
      .filter(({ id }) => answerOf(id, 'FROZE_IT') !== null)
      .map(({ id }) => id),
  ).toEqual(['beef', 'yogurt']);
  const suggestion = t('freeze.suggestion', { duration: '3 months' });
  expect(rowOf('beef').getByText(suggestion)).toBeVisible();

  pick('beef', 'FROZE_IT');
  expect(rowOf('beef').queryByText(suggestion)).toBeNull();
  pick('yogurt', 'FROZE_IT');
  expect(
    rowOf('yogurt').getByText(t('freeze.countedBefore'), { exact: false }),
  ).toBeVisible();
  save();
  await server.answered(RecordPantryStockCheckDocument);

  const storage = { storageState: 'FROZEN' };
  expect(
    server.requestsFor(
      RecordPantryStockCheckDocument,
      UpdatePantryItemDocument,
    ),
  ).toMatchObject([
    {
      input: {
        entries: [
          { pantryItemId: 'beef', answer: 'STILL_HAVE', version: 3, storage },
          { pantryItemId: 'yogurt', answer: 'STILL_GOOD', version: 2, storage },
        ],
      },
    },
  ]);
  expect(saidRecorded()).toEqual(['2 are in the freezer']);

  const [, options] = jest.mocked(toastService.success).mock.lastCall ?? [];
  expect(options?.action?.label).toBe(t('freeze.undo'));
  act(() => options?.action?.onPress());
  await server.answered(UpdatePantryItemDocument, 2);
  expect(server.requestsFor(UpdatePantryItemDocument)).toMatchObject([
    { input: { id: 'beef', storage: { storageState: 'AMBIENT' } } },
    { input: { id: 'yogurt', storage: { storageState: 'AMBIENT' } } },
  ]);
});

it('records food frozen after its date as held, never as still good', async () => {
  const server = naming(doubted(yogurt)).answers(
    RecordPantryStockCheckDocument,
    refusing(),
  );
  await openCheck(server, [yogurt]);

  pick('yogurt', 'FROZE_IT');
  pick('yogurt', 'FROZE_LATE');
  expect(answerOf('yogurt', 'FROZE_IT')).toBeSelected();
  expect(rowOf('yogurt').getByText(t('freeze.staysPast'))).toBeVisible();
  save();
  await server.answered(RecordPantryStockCheckDocument);

  expect(server.requestsFor(RecordPantryStockCheckDocument)).toMatchObject([
    {
      input: {
        entries: [
          {
            pantryItemId: 'yogurt',
            answer: 'STILL_HAVE',
            storage: { storageState: 'FROZEN' },
          },
        ],
      },
    },
  ]);
  expect(saidRecorded()).toEqual(['1 is in the freezer']);
});

it('counts a frozen row the server refused as nothing found', async () => {
  const server = naming(doubted(yogurt), doubted(eggs)).answers(
    RecordPantryStockCheckDocument,
    refusing({ id: 'yogurt', code: 'VALIDATION_FAILED' }),
  );
  await openCheck(server, [yogurt, eggs]);

  pick('yogurt', 'FROZE_IT');
  pick('eggs', 'STILL_HAVE');
  save();
  await server.answered(RecordPantryStockCheckDocument);

  expect(saidRecorded()).toEqual([
    t('pantryScreen.stockCheckRight', { count: 1 }),
  ]);
});

it('records Threw out with the reason picked', async () => {
  const server = naming(doubted(eggs)).answers(
    RecordPantryStockCheckDocument,
    refusing(),
  );
  const onDismiss = jest.fn();
  await openCheck(server, [eggs], { onDismiss });

  pick('eggs', 'USED_UP');
  pick('eggs', 'THREW_OUT');
  // Prefilled as the waste sheet is, and changed in two taps.
  fireEvent.press(screen.getByText(t('labels.expired')));
  fireEvent.press(screen.getByText(t('labels.mold')));
  save();
  await server.answered(RecordPantryStockCheckDocument);

  expect(server.requestsFor(RecordPantryStockCheckDocument)).toEqual([
    expect.objectContaining({
      input: expect.objectContaining({
        entries: [
          {
            pantryItemId: 'eggs',
            answer: 'THREW_OUT',
            version: 4,
            wasteReason: 'MOLD',
          },
        ],
      }),
    }),
  ]);
  expect(onDismiss).toHaveBeenCalled();
});

it("keeps a refused row's answer open and says why, the round saved", async () => {
  const server = naming(doubted(eggs), doubted(milk)).answers(
    RecordPantryStockCheckDocument,
    refusing({ id: 'milk', code: 'VERSION_CONFLICT' }),
  );
  const onDismiss = jest.fn();
  const onSaved = jest.fn();
  await openCheck(server, [eggs, milk], { onDismiss, onSaved });

  pick('eggs', 'STILL_HAVE');
  pick('milk', 'USED_UP');
  save();
  await server.answered(RecordPantryStockCheckDocument);

  expect(screen.getByText(t('pantryScreen.stockCheckStale'))).toBeVisible();
  expect(answerOf('milk', 'USED_UP')).toBeSelected();
  expect(onDismiss).not.toHaveBeenCalled();
  // Put away for the day: the refused row is answered again in this opening.
  expect(onSaved).toHaveBeenCalledTimes(1);
  expect(saidRecorded()).toEqual(['1 was right']);
});

it("asks before closing over a refused row's kept answer", async () => {
  const server = naming(doubted(eggs), doubted(milk)).answers(
    RecordPantryStockCheckDocument,
    refusing({ id: 'milk', code: 'VERSION_CONFLICT' }),
  );
  const onDismiss = jest.fn();
  await openCheck(server, [eggs, milk], { onDismiss });

  pick('eggs', 'STILL_HAVE');
  pick('milk', 'USED_UP');
  save();
  await server.answered(RecordPantryStockCheckDocument);
  fireEvent.press(screen.getByLabelText(t('labels.close')));

  expect(onDismiss).not.toHaveBeenCalled();
  expect(alertService.alert).toHaveBeenCalledWith(
    t('confirmations.discardChangesTitle'),
    t('confirmations.discardChanges'),
    expect.any(Array),
  );
});

/** Why each change the device could not save was refused, as Changes not saved lists it. */
function NotSaved() {
  const { changes } = useChangesNotSaved();
  return changes.map(({ id, reason }) => (
    <AppText key={id}>{`not saved: ${reason}`}</AppText>
  ));
}

it('puts a stack answered Used up back on the check when the server refuses the saved answer', async () => {
  const server = naming(doubted(eggs), doubted(milk)).fails(
    RecordPantryStockCheckDocument,
    new NetworkRequestError('Network request failed'),
    { times: 1 },
  );
  renderOnDevice(
    <>
      <StockCheckSheet visible onDismiss={jest.fn()} />
      <NotSaved />
    </>,
    { seed: kitchen(eggs, milk), link: server.link, realLinks: true },
  );
  await server.answered(StockToConfirmDocument);

  pick('eggs', 'USED_UP');
  pick('milk', 'STILL_HAVE');
  save();
  await server.answered(RecordPantryStockCheckDocument);
  expect(answerOf('eggs', 'USED_UP')).toBeNull();

  server.fails(
    RecordPantryStockCheckDocument,
    aRefusal('FORBIDDEN', { disposition: 'FAIL' }),
  );
  await queueDrained();

  expect(answerOf('eggs', 'USED_UP')).toBeVisible();
  expect(screen.getByText('not saved: forbidden')).toBeVisible();
});

it('says why a counted row was refused, its count kept', async () => {
  const server = naming(doubted(eggs)).answers(
    RecordPantryStockCheckDocument,
    refusing({ id: 'eggs', code: 'VERSION_CONFLICT' }),
  );
  await openCheck(server, [eggs]);

  countAs('eggs', '1');
  save();
  await server.answered(RecordPantryStockCheckDocument);

  expect(
    rowOf('eggs').getByText(t('pantryScreen.stockCheckStale')),
  ).toBeVisible();
  expect(rowOf('eggs').getByTestId(pantryTestIDs.countAmount)).toHaveProp(
    'value',
    '1',
  );
});

/** One purchase of a jar that says no size. */
const honey = aPantryItem({
  id: 'honey',
  name: 'Honey',
  version: 3,
  quantity: 1,
  unit: { symbol: 'jar' },
  batches: [aPantryItemBatch({ id: 'b1' })],
});
/** One purchase of a 64 fl oz carton. */
const carton = aPantryItem({
  id: 'milk',
  name: 'Milk',
  version: 2,
  quantity: 1,
  unit: { symbol: 'carton' },
  packageSize: { value: 64, unit: 'fl oz', type: 'VOLUME' },
  netWeightUnit: { symbol: 'fl oz', type: 'VOLUME' },
  batches: [aPantryItemBatch({ id: 'b1' })],
});
/** Two cartons bought on two days, the later of `size` fl oz. */
const twoCartons = (size: number) => ({
  ...carton,
  quantity: 2,
  batches: [64, size].map((value, index) =>
    aPantryItemBatch({
      id: `b${index + 1}`,
      quantity: 1,
      packageSize: { value, unit: 'fl oz', type: 'VOLUME' },
    }),
  ),
});
/** The last one, counted in pieces. */
const avocado = aPantryItem({
  id: 'avocado',
  name: 'Avocado',
  version: 5,
  quantity: 1,
  batches: [aPantryItemBatch({ id: 'b1' })],
});
const HALF_LEVEL = PART_LEVELS.indexOf(1 / 2);

it.each<[string, PantryItemSeed, number, string, object, string | null]>([
  [
    'half a jar as half of one',
    honey,
    HALF_LEVEL,
    '1/2',
    {
      answer: 'SOME_LEFT',
      packages: {
        fullPackages: 0,
        openPackage: { value: 0.5, unit: { id: 'unit-jar' } },
      },
    },
    'level',
  ],
  [
    'half a carton as what is in it',
    carton,
    HALF_LEVEL,
    '32 fl oz left',
    {
      answer: 'SOME_LEFT',
      packages: {
        fullPackages: 0,
        openPackage: { value: 32, unit: { id: 'unit-fl oz' } },
      },
    },
    'level',
  ],
  [
    'half a carton of two bought on two days as a full one and what is in it',
    twoCartons(64),
    HALF_LEVEL,
    '32 fl oz left in the open one',
    {
      answer: 'SOME_LEFT',
      packages: {
        fullPackages: 1,
        openPackage: { value: 32, unit: { id: 'unit-fl oz' } },
      },
    },
    'level',
  ],
  [
    'half a carton of two sizes as a part of one, which has no one size',
    twoCartons(32),
    HALF_LEVEL,
    '1/2',
    {
      answer: 'SOME_LEFT',
      packages: {
        fullPackages: 1,
        openPackage: { value: 0.5, unit: { id: 'unit-carton' } },
      },
    },
    'level',
  ],
  [
    'half of the last piece as half of one',
    avocado,
    HALF_LEVEL,
    '1/2',
    {
      answer: 'SOME_LEFT',
      packages: {
        fullPackages: 0,
        openPackage: { value: 0.5, unit: { id: 'unit-pc' } },
      },
    },
    // An avocado is no package.
    null,
  ],
  [
    'an empty jar as used up',
    honey,
    EMPTY_LEVEL,
    'Empty',
    { answer: 'USED_UP' },
    'level',
  ],
  [
    'a level left where it stood as still there',
    honey,
    FULL_LEVEL,
    'Full',
    { answer: 'STILL_HAVE' },
    'preset',
  ],
])('records %s', async (_case, stack, level, says, answer, givenBy) => {
  const server = naming(doubted(stack)).answers(
    RecordPantryStockCheckDocument,
    refusing(),
  );
  await openCheck(server, [stack]);

  recount(stack.id);
  fireEvent.press(screen.getByTestId(pantryTestIDs.packageLevelMark(level)));
  expect(
    screen.getByTestId(pantryTestIDs.packageLevel),
  ).toHaveAccessibilityValue({ text: says });
  save();
  await server.answered(RecordPantryStockCheckDocument);

  expect(server.requestsFor(RecordPantryStockCheckDocument)).toEqual([
    expect.objectContaining({
      input: expect.objectContaining({
        entries: [
          { pantryItemId: stack.id, version: stack.version, ...answer },
        ],
      }),
    }),
  ]);
  expect(counted('package_amount_stated')).toEqual(
    givenBy === null ? [] : [{ where: 'stock_check', by: givenBy }],
  );
});

it('opens the row being answered, and folds the others into what they say', async () => {
  await openCheck(naming(doubted(eggs), doubted(milk)), [eggs, milk]);
  const headOf = (name: string, expanded: boolean) =>
    screen.getByRole('button', { name: new RegExp(`^${name}`), expanded });

  // Marked, it has nothing to open before its answer.
  fireEvent.press(headOf('Eggs', false));
  expect(headOf('Eggs', false)).toBeVisible();
  countAs('eggs', '5');
  expect(headOf('Eggs', true)).toBeVisible();
  pick('milk', 'USED_UP');
  pick('milk', 'THREW_OUT');

  expect(headOf('Milk', true)).toBeVisible();
  expect(headOf('Eggs', false)).toBeVisible();
  expect(rowOf('eggs').getByText('2 pc → 5 pc')).toBeVisible();

  // Its own answer opens it again, the count kept.
  pick('eggs', 'STILL_HAVE');
  expect(rowOf('eggs').getByTestId(pantryTestIDs.countAmount)).toHaveProp(
    'value',
    '5',
  );
});

// Found stock joins the rest unless it was bought, which vouches for what was
// there where its date has come.
it('records more than the pantry says as found, or as just bought, and says what it found', async () => {
  const cream = aPantryItem({ ...yogurt, id: 'cream', name: 'Cream' });
  const checked = [eggs, milk, cream, honey, yogurt];
  const server = naming(...checked.map(stack => doubted(stack))).answers(
    RecordPantryStockCheckDocument,
    refusing(),
  );
  await openCheck(server, checked);

  countAs('eggs', '5');
  countAs('milk', '3');
  fireEvent.press(rowOf('milk').getByTestId(pantryTestIDs.countJustBought));
  pick('cream', 'STILL_GOOD');
  pick('cream', 'SOME_LEFT');
  fireEvent.changeText(
    rowOf('cream').getByTestId(pantryTestIDs.countAmount),
    '2',
  );
  fireEvent.press(rowOf('cream').getByTestId(pantryTestIDs.countJustBought));
  pick('honey', 'STILL_HAVE');
  pick('yogurt', 'USED_UP');
  save();
  await server.answered(RecordPantryStockCheckDocument);

  const packages = (fullPackages: number) => ({
    fullPackages,
    openPackage: { value: 0, unit: { id: 'unit-pc' } },
  });
  const justBought = { newStock: { today: todayKey() } };
  expect(server.requestsFor(RecordPantryStockCheckDocument)).toEqual([
    expect.objectContaining({
      input: expect.objectContaining({
        entries: [
          {
            pantryItemId: 'eggs',
            answer: 'SOME_LEFT',
            version: 4,
            packages: packages(5),
            found: { isCombined: true },
          },
          {
            pantryItemId: 'milk',
            answer: 'SOME_LEFT',
            version: 7,
            packages: packages(3),
            found: justBought,
          },
          {
            pantryItemId: 'cream',
            answer: 'STILL_GOOD',
            version: 2,
            stillGoodDays: 4,
            packages: packages(2),
            found: justBought,
          },
          { pantryItemId: 'honey', answer: 'STILL_HAVE', version: 3 },
          { pantryItemId: 'yogurt', answer: 'USED_UP', version: 2 },
        ],
      }),
    }),
  ]);
  expect(counted('stock_counted')).toEqual([
    { where: 'stock_check', went: 'up', extra: 'here' },
    { where: 'stock_check', went: 'up', extra: 'bought' },
    { where: 'stock_check', went: 'up', extra: 'bought' },
  ]);
  expect(saidRecorded()).toEqual(['1 was right, 3 changed, 1 is gone']);
});

it('says once how many foods the check found gone, and where they are now', async () => {
  const checked = [eggs, milk, yogurt];
  const server = naming(...checked.map(stack => doubted(stack))).fails(
    RecordPantryStockCheckDocument,
    new NetworkRequestError('Network request failed'),
    { times: 1 },
  );
  renderOnDevice(<StockCheckSheet visible onDismiss={jest.fn()} />, {
    seed: kitchen(...checked),
    link: server.link,
    realLinks: true,
  });
  await server.answered(StockToConfirmDocument);

  for (const { id } of checked) pick(id, 'USED_UP');
  save();
  await server.answered(RecordPantryStockCheckDocument);

  expect(saidRecorded()).toEqual([
    '3 are gone | 3 foods ran out, now under Out of stock',
  ]);
});

it("asks a refused level again from where the stack stands by then, so saving it unmoved keeps another member's use", async () => {
  const server = naming(doubted(honey)).answers(
    RecordPantryStockCheckDocument,
    refusing({ id: 'honey', code: 'VERSION_CONFLICT' }),
  );
  await openCheck(server, [honey]);
  const slider = () => screen.getByTestId(pantryTestIDs.packageLevel);
  const mark = (level: number) =>
    fireEvent.press(screen.getByTestId(pantryTestIDs.packageLevelMark(level)));

  recount('honey');
  mark(EMPTY_LEVEL);
  save();
  await server.answered(RecordPantryStockCheckDocument);
  // Another member used half of it.
  act(() =>
    seedDevice(
      ...kitchen({ ...honey, version: 4, quantity: 0.5, fullPackages: 0 }),
    ),
  );

  expect(screen.getByText(t('pantryScreen.stockCheckStale'))).toBeVisible();
  expect(slider()).toHaveAccessibilityValue({ text: '1/2' });

  // Moved, the row is answered again, and says so no more.
  mark(EMPTY_LEVEL);
  expect(screen.queryByText(t('pantryScreen.stockCheckStale'))).toBeNull();
  mark(HALF_LEVEL);
  save();
  await server.answered(RecordPantryStockCheckDocument, 2);

  expect(server.requestsFor(RecordPantryStockCheckDocument)[1]).toMatchObject({
    input: {
      entries: [{ pantryItemId: 'honey', version: 4, answer: 'STILL_HAVE' }],
    },
  });
});

// No one level is of two open jars, so the slider is over what they hold together.
it('asks for the one amount of a stack with two part-used jars', async () => {
  const stack = {
    ...honey,
    quantity: 0.75,
    fullPackages: 0,
    batches: [
      aPantryItemBatch({ id: 'b1', quantity: 0.25 }),
      aPantryItemBatch({ id: 'b2', quantity: 0.5 }),
    ],
  };
  await openCheck(naming(doubted(stack)), [stack]);

  recount(stack.id);

  const amount = screen.getByTestId(pantryTestIDs.countAmount);
  expect(amount).toHaveDisplayValue('3/4');
  expect(
    screen.getByTestId(pantryTestIDs.packageLevel),
  ).toHaveAccessibilityValue({ text: 'All' });
  fireEvent.press(
    screen.getByTestId(pantryTestIDs.packageLevelMark(HALF_LEVEL)),
  );
  expect(amount).toHaveDisplayValue('0.38');
});

it.each([
  {
    what: 'it cannot read',
    of: eggs,
    error: () => t('errors.invalidQuantity'),
  },
  {
    what: 'that splits what is only counted whole',
    of: { ...eggs, isWholePortionsOnly: true },
    typed: '1 1/2',
    error: () => t('errors.countedWhole'),
  },
])(
  'refuses a count $what on the field, and sends nothing',
  async ({ of, typed = '', error }) => {
    const server = naming(doubted(of), doubted(milk));
    const onDismiss = jest.fn();
    await openCheck(server, [of, milk], { onDismiss });

    // Another row takes a part of one.
    countAs('milk', '1 1/2');
    countAs('eggs', typed);
    // Saving checks the form first, asynchronously.
    await userEvent
      .setup()
      .press(screen.getByTestId(pantryTestIDs.stockCheckSave));

    expect(screen.getAllByText(error())).toHaveLength(1);
    expect(server.requestsFor(RecordPantryStockCheckDocument)).toEqual([]);
    expect(onDismiss).not.toHaveBeenCalled();
  },
);

it("says the server's evidence once when every row shares it", async () => {
  await openCheck(naming(doubted(eggs), doubted(milk, ['PAST_EXPIRY'])), [
    eggs,
    milk,
  ]);

  const confirmed = new RegExp(
    t('pantryScreen.stockLastConfirmed', { when: '' }).trim(),
  );
  expect(screen.getAllByText(confirmed)).toHaveLength(1);
  const pastExpiry = t('pantryScreen.stockDoubtPastExpiry');
  expect(rowOf('milk').getByText(pastExpiry)).toBeVisible();
  expect(rowOf('eggs').queryByText(pastExpiry)).toBeNull();
});

it('offers Still good in place of Still have on a row whose date has come', async () => {
  const rice = aPantryItem({ id: 'rice', name: 'Rice' });
  await openCheck(naming(doubted(yogurt), doubted(rice)), [yogurt, rice]);

  expect(answerOf('yogurt', 'STILL_GOOD')).toBeVisible();
  expect(answerOf('yogurt', 'STILL_HAVE')).toBeNull();
  expect(answerOf('rice', 'STILL_HAVE')).toBeVisible();
  expect(answerOf('rice', 'STILL_GOOD')).toBeNull();
});

it.each<{ answer: GivenAnswer; name: string }>([
  { answer: 'STILL_GOOD', name: t('pantryScreen.stockCheckStillGood') },
  { answer: 'FROZE_IT', name: t('freeze.stated') },
])('keeps "$name" shown while its save moves the date on', async row => {
  const server = naming(doubted(yogurt)).holds(RecordPantryStockCheckDocument);
  await openCheck(server, [yogurt]);

  pick('yogurt', row.answer);
  save();
  // Sent and unanswered: the device holds the date moved on already.
  await server.receives(RecordPantryStockCheckDocument);

  const given = answerOf('yogurt', row.answer);
  expect(given).toBeSelected();
  expect(within(given!).getByText(row.name)).toBeVisible();
});

// Each check's stacks are cached under its own ids (`Query.pantryItemsByIds`).
it("shows none of a reminder's stacks in the next one's check", async () => {
  const server = new EdgeServer()
    .answers(StockCheckOfStacksDocument, {
      pantryItemsByIds: [doubted(milk)],
    })
    .holds(StockCheckOfStacksDocument, {
      when: ({ ids }) => JSON.stringify(ids) === '["peas"]',
    });
  const sheet = (visible: boolean, id: string) => (
    <StockCheckSheet
      visible={visible}
      pantryItemIds={[id]}
      onDismiss={jest.fn()}
    />
  );
  const { rerender } = renderOnDevice(sheet(true, 'milk'), {
    seed: kitchen(milk, aPantryItem({ id: 'peas', name: 'Peas' })),
    link: server.link,
  });
  await server.answered(StockCheckOfStacksDocument);
  const milkRow = () =>
    screen.queryByTestId(pantryTestIDs.stockCheckRow('milk'));
  expect(milkRow()).toBeVisible();

  rerender(sheet(false, 'milk'));
  rerender(sheet(true, 'peas'));
  await server.receives(StockCheckOfStacksDocument, 2);

  expect(milkRow()).toBeNull();
});
