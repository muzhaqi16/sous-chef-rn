import { act, waitFor } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import {
  aPantry,
  aPantryItem,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import { usePantryItem } from '#entities/pantryItem/pantryItemData';
import type { StockCheckChoice } from '#features/pantry/domain/stockCheck';
import { translateIn } from '#i18n';
import { useStore } from '#store';
import { todayKey } from '#utils/dateUtils';
import { addDaysToKey } from '#domain/dateKey';
import {
  useStockCheck,
  useStockCheckOf,
  type StockCheckRow,
  type StockCheckSource,
} from '../useStockCheck';
import {
  RecordPantryStockCheckDocument,
  StockCheckOfStacksDocument,
  StockToConfirmDocument,
} from '../useStockCheck.generated';

const t = translateIn('pantry');

const TODAY = todayKey();

/** The stacks the server names for a check, each doubtful. */
const named = (...stacks: readonly PantryItemSeed[]) =>
  stacks.map(({ id, version = 1 }) => ({
    id,
    version,
    stockConfidence: { level: 'LOW' as const, reasons: [] },
  }));

/** A server that names `stacks` for the kitchen's check. */
const naming = (...stacks: readonly PantryItemSeed[]) =>
  new EdgeServer().answers(StockToConfirmDocument, {
    pantry: { id: 'P1', version: 1, stockToConfirm: named(...stacks) },
  });

const PANTRY_NAMES = { P1: 'Kitchen', P2: 'Cabin' } as const;

/**
 * The server's answer to the kitchen's check: each row's outcome, with the
 * stack as it `landed` where the answer states it, and the kitchen as the
 * device holds it with `left` still to check.
 */
const recorded = (
  outcomes: readonly {
    id: string;
    refused?: 'VERSION_CONFLICT';
    landed?: { version: number; quantity: { value: number } };
  }[],
  left: readonly PantryItemSeed[] = [],
): AnswerOf<typeof RecordPantryStockCheckDocument> => ({
  recordPantryStockCheck: {
    __typename: 'RecordPantryStockCheckPayload',
    pantry: {
      id: 'P1',
      homeId: 'h1',
      name: PANTRY_NAMES.P1,
      description: null,
      isDefault: false,
      version: 1,
      stockToConfirm: left.map(({ id, version = 1 }) => ({ id, version })),
    },
    results: outcomes.map(({ id, refused, landed }) => ({
      pantryItemId: id,
      didSucceed: !refused,
      failure: refused ? { code: refused, issues: [] } : null,
      pantryItem: landed ? { id, ...landed } : null,
    })),
  },
});

/** The kitchen, the selected pantry of its home, holding `stacks`. */
const kitchen = (...stacks: readonly PantryItemSeed[]) => [
  anAccount(),
  aHome({ id: 'h1', pantries: ['P1'] }),
  aPantry({ id: 'P1', name: PANTRY_NAMES.P1, selected: true, items: stacks }),
];

/** The kitchen's check over `server`, and what the device holds of `watched`. */
const checkOn = (server: EdgeServer, seed = kitchen(), watched = '') =>
  renderHookOnDevice(
    () => ({ check: useStockCheck(), held: usePantryItem(watched || null) }),
    { seed, link: server.link },
  );

/** The rows of the check once the server has named them. */
const rowsOf = async (
  server: EdgeServer,
  result: { current: { check: StockCheckSource } },
) => {
  await server.answered(StockToConfirmDocument);
  return result.current.check.rows;
};

const answer = async (
  source: StockCheckSource,
  answers: readonly { row: StockCheckRow; choice: StockCheckChoice }[],
) => {
  let answered: Awaited<ReturnType<StockCheckSource['answer']>> | undefined;
  await act(async () => {
    answered = await source.answer(answers);
  });
  return answered;
};

/** The entries of each check the server received. */
const sentChecks = (server: EdgeServer) =>
  server.requestsFor(RecordPantryStockCheckDocument).map(({ input }) => input);

const eggs = aPantryItem({ id: 'eggs', name: 'Eggs', version: 4, quantity: 2 });
const milk = aPantryItem({ id: 'milk', name: 'Milk', version: 7, quantity: 2 });

beforeEach(() => useStore.setState({ isOnline: true, apiReachable: true }));

// CHECK-01 / CHECK-03: each row goes against the version it was seen at, under
// one observation time and key; a row the server finds moved comes back.
it('sends each answer against the version seen, and hands back a stale row', async () => {
  const server = naming(eggs, milk).answers(
    RecordPantryStockCheckDocument,
    recorded([{ id: 'eggs' }, { id: 'milk', refused: 'VERSION_CONFLICT' }]),
  );
  const { result } = checkOn(server, kitchen(eggs, milk));
  const [eggRow, milkRow] = await rowsOf(server, result);
  if (!eggRow || !milkRow) throw new Error('the check names both stacks');

  const answered = await answer(result.current.check, [
    { row: eggRow, choice: { answer: 'SOME_LEFT', quantity: 6 } },
    { row: milkRow, choice: { answer: 'USED_UP' } },
  ]);

  expect(sentChecks(server)).toEqual([
    expect.objectContaining({
      pantryId: 'P1',
      // The household's day: a Still have on a passed date moves it on from it.
      today: TODAY,
      checkedAt: expect.any(String),
      entries: [
        {
          pantryItemId: 'eggs',
          answer: 'SOME_LEFT',
          version: 4,
          quantity: { value: 6, unit: { id: 'unit-pc' } },
        },
        { pantryItemId: 'milk', answer: 'USED_UP', version: 7 },
      ],
    }),
  ]);
  expect(answered).toEqual({
    unsent: [],
    refused: [
      {
        pantryItemId: 'milk',
        why: t('pantryScreen.stockCheckStale'),
        field: null,
      },
    ],
  });
});

// A count with no unit picked is in the stack's own: the server never picks one.
it('recounts with no unit picked in the unit the stack is counted in', async () => {
  const server = naming(eggs).answers(
    RecordPantryStockCheckDocument,
    recorded([{ id: 'eggs' }]),
  );
  const { result } = checkOn(server, kitchen(eggs));
  const [eggRow] = await rowsOf(server, result);
  if (!eggRow) throw new Error('the check names the eggs');

  await answer(result.current.check, [
    { row: eggRow, choice: { answer: 'SOME_LEFT', quantity: 3 } },
  ]);

  expect(sentChecks(server)).toEqual([
    expect.objectContaining({
      entries: [
        {
          pantryItemId: 'eggs',
          answer: 'SOME_LEFT',
          version: 4,
          quantity: { value: 3, unit: { id: 'unit-pc' } },
        },
      ],
    }),
  ]);
});

// CHECK-04: a carton found holding 40 of its 64 fl oz reads so at once, as
// the server will record it: one carton, 40 fl oz left in it.
it('shows a partial package as found while the check is queued', async () => {
  const carton = aPantryItem({
    id: 'milk',
    name: 'Milk',
    version: 3,
    quantity: 2,
    unit: { symbol: 'carton' },
    packageSize: { value: 64, unit: 'fl oz', type: 'VOLUME' },
    netWeightUnit: { symbol: 'fl oz', type: 'VOLUME' },
  });
  const server = naming(carton).answers(RecordPantryStockCheckDocument, {
    recordPantryStockCheck: null,
  });
  const { result } = checkOn(server, kitchen(carton), 'milk');
  const [milkRow] = await rowsOf(server, result);
  if (!milkRow?.contents) throw new Error('the carton is counted inside');
  expect(milkRow.contents.unitSymbol).toBe('fl oz');

  await answer(result.current.check, [
    {
      row: milkRow,
      choice: {
        answer: 'SOME_LEFT',
        quantity: 1,
        contents: { amount: 40, unitId: milkRow.contents.unitId },
      },
    },
  ]);

  expect(sentChecks(server)[0]).toMatchObject({
    entries: [
      {
        quantity: { value: 1, unit: { id: 'unit-carton' } },
        remaining: { value: 40, unit: { id: milkRow.contents.unitId } },
      },
    ],
  });
  expect(result.current.held).toMatchObject({
    quantity: 1,
    remainingNetWeight: 40,
  });
});

// A stack the device holds empty leaves the check, as the server checks only
// stock it holds: at once, whether the write is answered or queued.
describe('what is left to check after the eggs are used up', () => {
  const answerEggsUsedUp = async (server: EdgeServer) => {
    const { result } = checkOn(server, kitchen(eggs, milk));
    const [eggRow] = await rowsOf(server, result);
    if (eggRow?.id !== 'eggs') throw new Error('the eggs come first');
    await answer(result.current.check, [
      { row: eggRow, choice: { answer: 'USED_UP' } },
    ]);
    return result.current.check.rows.map(row => row.id);
  };

  it('drops the eggs once the server records them used up', async () => {
    const server = naming(eggs, milk).answers(
      RecordPantryStockCheckDocument,
      recorded(
        [{ id: 'eggs', landed: { version: 5, quantity: { value: 0 } } }],
        [milk],
      ),
    );

    expect(await answerEggsUsedUp(server)).toEqual(['milk']);
  });

  it('drops the eggs while the write is queued', async () => {
    const server = naming(eggs, milk).answers(RecordPantryStockCheckDocument, {
      recordPantryStockCheck: null,
    });

    expect(await answerEggsUsedUp(server)).toEqual(['milk']);
  });
});

// 4.4: evidence the device does not hold is never stated as a level or a list.
it('reads a stack with no confidence answer as unknown, never HIGH', async () => {
  const server = new EdgeServer().answers(StockToConfirmDocument, {
    pantry: {
      id: 'P1',
      version: 1,
      stockToConfirm: [{ id: 'eggs', version: 4, stockConfidence: null }],
    },
  });
  const { result } = checkOn(server, kitchen(eggs));

  expect(await rowsOf(server, result)).toEqual([
    expect.objectContaining({ id: 'eggs', level: null, reasons: [] }),
  ]);
});

// Confidence is for a day, and offline the device answers the read itself
// with whatever day it holds: only the API's answer is today's.
it("reads how sure an answer is as unknown while it is not the API's", async () => {
  useStore.setState({ apiReachable: false });
  const server = new EdgeServer().answers(StockToConfirmDocument, {
    pantry: {
      id: 'P1',
      version: 1,
      stockToConfirm: [
        {
          id: 'eggs',
          version: 4,
          stockConfidence: {
            level: 'LOW',
            reasons: [],
            lastConfirmedAt: '2026-11-01T09:00:00.000Z',
          },
        },
      ],
    },
  });
  const { result } = checkOn(server, kitchen(eggs));

  expect(await rowsOf(server, result)).toEqual([
    expect.objectContaining({
      id: 'eggs',
      level: null,
      reasons: [],
      lastConfirmedAt: null,
    }),
  ]);
});

// REL-03: another pantry's check is never this one's, however alike its stacks.
it("shows no other pantry's check after a switch, while this one's is read", async () => {
  const server = new EdgeServer()
    .answers(StockToConfirmDocument, {
      pantry: { id: 'P1', version: 1, stockToConfirm: named(eggs) },
    })
    .holds(StockToConfirmDocument, {
      when: ({ pantryId }) => pantryId === 'P2',
    });
  const { result } = checkOn(server, [
    anAccount(),
    aHome({ id: 'h1', pantries: ['P1', 'P2'] }),
    aPantry({ id: 'P1', name: PANTRY_NAMES.P1, selected: true, items: [eggs] }),
    aPantry({ id: 'P2', name: PANTRY_NAMES.P2 }),
  ]);
  expect((await rowsOf(server, result)).map(row => row.id)).toEqual(['eggs']);

  act(() => {
    useStore.setState({ selectedPantryId: 'P2' });
  });
  await server.receives(StockToConfirmDocument, 2);

  expect(server.requestsFor(StockToConfirmDocument)[1]).toMatchObject({
    pantryId: 'P2',
  });
  expect(result.current.check.rows).toEqual([]);
});

it('is offline, never an empty check, when the device holds no answer', async () => {
  useStore.setState({ isOnline: false, apiReachable: false });
  const server = new EdgeServer().fails(
    StockToConfirmDocument,
    new Error('offline'),
  );
  const { result } = checkOn(server, kitchen(eggs));

  expect(await rowsOf(server, result)).toEqual([]);
  expect(result.current.check.state).toBe('offline');
});

// A reminder can name stacks in two pantries of a home: a check belongs to
// one pantry, so each pantry's answers go as a check of their own. The pantry's
// own check is asked for again, without what was answered.
it('answers named stacks in two pantries as one check each', async () => {
  const peas = aPantryItem({ id: 'peas', name: 'Peas', version: 5 });
  const server = naming(milk, eggs)
    .answers(StockCheckOfStacksDocument, {
      pantryItemsByIds: named(milk, peas),
    })
    .answers(
      RecordPantryStockCheckDocument,
      recorded([{ id: 'milk' }, { id: 'peas' }]),
    );
  const { result } = renderHookOnDevice(
    () => ({ check: useStockCheckOf(['milk', 'peas']), own: useStockCheck() }),
    {
      seed: [
        anAccount(),
        aHome({ id: 'h1', pantries: ['P1', 'P2'] }),
        aPantry({
          id: 'P1',
          name: PANTRY_NAMES.P1,
          selected: true,
          items: [milk, eggs],
        }),
        aPantry({ id: 'P2', name: PANTRY_NAMES.P2, items: [peas] }),
      ],
      link: server.link,
    },
  );
  await server.answered(StockCheckOfStacksDocument);
  await server.answered(StockToConfirmDocument);
  const ownIds = () => result.current.own.rows.map(({ id }) => id);
  expect(ownIds()).toEqual(['milk', 'eggs']);
  const [milkRow, peasRow] = result.current.check.rows;
  if (!milkRow || !peasRow) throw new Error('the reminder names both stacks');
  server.answers(StockToConfirmDocument, {
    pantry: { id: 'P1', version: 1, stockToConfirm: named(eggs) },
  });

  await answer(result.current.check, [
    { row: milkRow, choice: { answer: 'STILL_HAVE' } },
    { row: peasRow, choice: { answer: 'USED_UP' } },
  ]);

  expect(sentChecks(server)).toMatchObject([
    {
      pantryId: 'P1',
      entries: [{ pantryItemId: 'milk', answer: 'STILL_HAVE' }],
    },
    { pantryId: 'P2', entries: [{ pantryItemId: 'peas', answer: 'USED_UP' }] },
  ]);
  await waitFor(() => expect(ownIds()).toEqual(['eggs']));
});

// Still good: a stack whose date has come is vouched for, and its date moves
// on by the server's step at once, as a guess, before the answer lands.
it('moves a due stack on by its step when it is answered Still good', async () => {
  const yogurt = aPantryItem({
    id: 'yogurt',
    name: 'Yogurt',
    version: 3,
    expiresOn: addDaysToKey(TODAY, -2),
    expiryKind: 'LABEL',
    stillGoodStepDays: 4,
    stillGoodKind: 'PERISHABLE_ESTIMATE',
  });
  const rice = aPantryItem({
    id: 'rice',
    name: 'Rice',
    expiresOn: addDaysToKey(TODAY, 100),
  });
  const server = naming(yogurt, rice).answers(RecordPantryStockCheckDocument, {
    recordPantryStockCheck: null,
  });
  const { result } = checkOn(server, kitchen(yogurt, rice), 'yogurt');
  const [yogurtRow, riceRow] = await rowsOf(server, result);
  if (!yogurtRow) throw new Error('the yogurt is named');
  const movedOn = {
    expiresOn: addDaysToKey(TODAY, 4),
    expiryKind: 'PERISHABLE_ESTIMATE',
  };
  expect(yogurtRow.stillGood).toEqual({ ...movedOn, statedDays: null });
  expect(riceRow?.stillGood).toBeNull();

  await answer(result.current.check, [
    { row: yogurtRow, choice: { answer: 'STILL_GOOD' } },
  ]);

  expect(sentChecks(server)[0]).toMatchObject({
    today: TODAY,
    entries: [{ pantryItemId: 'yogurt', answer: 'STILL_GOOD', version: 3 }],
  });
  expect(result.current.held).toMatchObject(movedOn);
});
