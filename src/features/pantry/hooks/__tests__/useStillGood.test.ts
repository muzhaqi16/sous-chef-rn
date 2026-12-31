import { act } from '@testing-library/react-native';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { withoutUnit } from '#/test-utils/builders/reference';
import { anAccount } from '#/test-utils/builders/account';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import { saidRecorded } from '#/test-utils/stockMessages';
import { addDaysToKey } from '#domain/dateKey';
import { usePantryItem } from '#entities/pantryItem/pantryItemData';
import { UpdatePantryItemDocument } from '#features/pantry/graphql/pantry.generated';
import { RecordPantryStockCheckDocument } from '#features/pantry/hooks/useStockCheck.generated';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { todayKey } from '#utils/dateUtils';
import { useStillGood } from '../useStillGood';

const t = translateIn('pantry');
const day = (days: number) => addDaysToKey(todayKey(), days);

/** Yogurt a day past its date. */
function pastDate(
  over: Partial<PantryItemSeed> = {},
  lacks: readonly string[] = [],
) {
  const server = new EdgeServer()
    .answers(RecordPantryStockCheckDocument, { recordPantryStockCheck: null })
    .answers(UpdatePantryItemDocument, { updatePantryItem: null });
  const alert = jest.spyOn(alertService, 'alert').mockImplementation();
  const { result } = renderHookOnDevice(
    () => ({ ask: useStillGood(), stack: usePantryItem('yogurt') }),
    {
      seed: [
        anAccount({ id: 'user-1' }),
        aPantry({
          id: 'p1',
          items: [
            aPantryItem({
              id: 'yogurt',
              name: 'Yogurt',
              expiresOn: day(-1),
              expiryKind: 'LABEL',
              stillGoodStepDays: 4,
              stillGoodKind: 'PERISHABLE_ESTIMATE',
              batches: [
                aPantryItemBatch({
                  id: 'b1',
                  expiresOn: day(-1),
                  expiryKind: 'LABEL',
                }),
              ],
              ...over,
            }),
          ],
        }),
        ...lacks.map(withoutUnit),
      ],
      link: server.link,
    },
  );
  const ask = () => {
    act(() => result.current.ask?.('yogurt'));
    return alert.mock.lastCall?.[2] ?? [];
  };
  /** Answers the question that shows. */
  const choose = async (text: string) => {
    const choice = alert.mock.lastCall?.[2]?.find(
      button => button.text === text,
    );
    if (!choice) throw new Error(`no choice ${text}`);
    await act(async () => {
      choice.onPress?.();
    });
  };
  return {
    server,
    ask,
    alert,
    choose,
    stack: () => result.current.stack,
    pick: (text: string) => {
      ask();
      return choose(text);
    },
  };
}

const YES = t('stillGood.confirm', { duration: '4 days' });

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(toastService, 'success').mockImplementation();
});

const FROZE_IT = t('freeze.stated');

it.each<{ food: string; over: Partial<PantryItemSeed>; choices: string[] }>([
  {
    food: 'food allowed 4 days',
    over: { stillGoodMaxDays: 4 },
    choices: [YES, FROZE_IT],
  },
  {
    food: 'food allowed a year',
    over: { stillGoodMaxDays: 365 },
    choices: [YES, t('stillGood.confirm', { duration: '7 days' }), FROZE_IT],
  },
  {
    food: 'food in the freezer already',
    over: { stillGoodMaxDays: 4, storageState: 'FROZEN' },
    choices: [YES],
  },
])(
  'asks for the step the server gives, another week where it allows one, or whether it was frozen: $food',
  ({ over, choices }) => {
    expect(
      pastDate(over)
        .ask()
        .map(({ text }) => text),
    ).toEqual([...choices, t('labels.cancel')]);
  },
);

it.each<{ food: string; over: Partial<PantryItemSeed>; advice: string[] }>([
  {
    food: 'food that keeps, by a guessed date',
    over: { stillGoodMaxDays: 365, expiryKind: 'PERISHABLE_ESTIMATE' },
    advice: [t('stillGood.look')],
  },
  {
    food: 'raw meat, by a guessed date',
    over: { stillGoodMaxDays: 2, expiryKind: 'PERISHABLE_ESTIMATE' },
    advice: [t('stillGood.look'), t('stillGood.unseen')],
  },
  {
    food: "food that keeps, by its label's date",
    over: { stillGoodMaxDays: 365, expiryKind: 'LABEL' },
    advice: [t('stillGood.look'), t('stillGood.labelDate')],
  },
])('gives the advice that fits $food', ({ over, advice }) => {
  const stack = pastDate(over);
  stack.ask();
  expect(stack.alert).toHaveBeenCalledWith(
    t('stillGood.title'),
    advice.join(' '),
    expect.anything(),
  );
});

it.each([
  { why: 'the date is ahead', over: { expiresOn: day(2) } },
  {
    why: 'the server gave no step',
    over: { stillGoodStepDays: null, stillGoodKind: null },
  },
])('asks nothing while $why', ({ over }) => {
  const yogurt = pastDate(over);
  yogurt.ask();
  expect(yogurt.alert).not.toHaveBeenCalled();
});

it.each<{
  held: string;
  packages: string[];
  stated: { stillGoodDays?: number };
  lacks?: string[];
}>([
  { held: 'one package, by its own step', packages: ['b1'], stated: {} },
  {
    held: 'two, by the days shown',
    packages: ['b1', 'b2'],
    stated: { stillGoodDays: 4 },
  },
  {
    held: 'one, in a unit the device does not hold',
    packages: ['b1'],
    stated: {},
    lacks: ['pc'],
  },
])(
  'moves the date on as a guess, through a stock check, and says so: $held',
  async ({ packages, stated, lacks }) => {
    const yogurt = pastDate(
      {
        batches: packages.map(id =>
          aPantryItemBatch({ id, expiresOn: day(-1), expiryKind: 'LABEL' }),
        ),
      },
      lacks,
    );
    await yogurt.pick(YES);

    expect(yogurt.stack()?.expiresOn).toBe(day(4));
    expect(yogurt.stack()?.expiryKind).toBe('PERISHABLE_ESTIMATE');
    const [check] = yogurt.server.requestsFor(RecordPantryStockCheckDocument);
    expect(check?.input).toEqual(
      expect.objectContaining({
        entries: [
          {
            pantryItemId: 'yogurt',
            answer: 'STILL_GOOD',
            version: expect.any(Number),
            ...stated,
          },
        ],
      }),
    );
    expect(toastService.success).toHaveBeenCalledWith(
      t('stillGood.done', { name: 'Yogurt', duration: '4 days' }),
    );
  },
);

it('offers a few days or another week too, and sends the days picked', async () => {
  const cheese = pastDate({
    shelfLifeDays: 21,
    stillGoodStepDays: 11,
    stillGoodKind: 'PERISHABLE_ESTIMATE',
  });
  const offered = (days: string) => t('stillGood.confirm', { duration: days });
  expect(cheese.ask().map(({ text }) => text)).toEqual([
    offered('3 days'),
    offered('7 days'),
    offered('11 days'),
    FROZE_IT,
    t('labels.cancel'),
  ]);

  await cheese.pick(offered('7 days'));

  expect(cheese.stack()?.expiresOn).toBe(day(7));
  expect(
    cheese.server.requestsFor(RecordPantryStockCheckDocument),
  ).toMatchObject([
    { input: { entries: [{ answer: 'STILL_GOOD', stillGoodDays: 7 }] } },
  ]);
});

it.each<{
  went: string;
  over: Partial<PantryItemSeed>;
  picks: string[];
  answer: string;
  isPastDate: boolean;
}>([
  {
    went: 'on the day of its date',
    over: { expiresOn: day(0) },
    picks: [FROZE_IT],
    answer: 'STILL_GOOD',
    isPastDate: false,
  },
  {
    went: 'before a date now past',
    over: {},
    picks: [FROZE_IT, t('freeze.beforeDate')],
    answer: 'STILL_GOOD',
    isPastDate: false,
  },
  {
    went: 'after its date',
    over: {},
    picks: [FROZE_IT, t('freeze.afterDate')],
    answer: 'STILL_HAVE',
    isPastDate: true,
  },
])(
  'moves food frozen $went to the freezer, vouched for only if it went in on time, with Undo',
  async ({ over, picks, answer, isPastDate }) => {
    const yogurt = pastDate({
      storageState: 'REFRIGERATED',
      stillGoodMaxDays: 4,
      batches: [],
      ...over,
    });
    yogurt.ask();
    for (const text of picks) await yogurt.choose(text);

    expect(
      yogurt.server.requestsFor(
        RecordPantryStockCheckDocument,
        UpdatePantryItemDocument,
      ),
    ).toMatchObject([
      {
        input: {
          entries: [
            {
              pantryItemId: 'yogurt',
              answer,
              storage: { storageState: 'FROZEN', storageLocation: null },
            },
          ],
        },
      },
    ]);
    expect(yogurt.stack()).toMatchObject({
      storageState: 'FROZEN',
      wasPastDateWhenFrozen: isPastDate,
    });
    expect(saidRecorded()).toEqual([t('freeze.done', { name: 'Yogurt' })]);

    const [, options] = jest.mocked(toastService.success).mock.lastCall ?? [];
    await act(async () => options?.action?.onPress());
    // Vouched for, its date stays moved on.
    expect(yogurt.stack()).toMatchObject({
      storageState: 'REFRIGERATED',
      expiresOn: isPastDate ? day(-1) : day(4),
      wasPastDateWhenFrozen: false,
    });
  },
);

it('says nothing was done where the answer is refused', async () => {
  const yogurt = pastDate({
    expiresOn: day(0),
    storageState: 'REFRIGERATED',
  });
  yogurt.server.fails(RecordPantryStockCheckDocument, aRefusal('FORBIDDEN'));
  await yogurt.pick(FROZE_IT);

  expect(yogurt.stack()).toMatchObject({
    storageState: 'REFRIGERATED',
    expiresOn: day(0),
  });
  expect(toastService.success).not.toHaveBeenCalled();
});
