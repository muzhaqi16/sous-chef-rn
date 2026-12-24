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
import { addDaysToKey } from '#domain/dateKey';
import { usePantryItem } from '#entities/pantryItem/pantryItemData';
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
  const server = new EdgeServer().answers(RecordPantryStockCheckDocument, {
    recordPantryStockCheck: null,
  });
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
  return {
    server,
    ask,
    alert,
    stack: () => result.current.stack,
    pick: async (text: string) => {
      const choice = ask().find(button => button.text === text);
      if (!choice) throw new Error(`no choice ${text}`);
      await act(async () => {
        choice.onPress?.();
      });
    },
  };
}

const YES = t('stillGood.confirm', { duration: '4 days' });

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(toastService, 'success').mockImplementation();
});

it.each([
  { most: 4, others: [] },
  { most: 365, others: [t('stillGood.confirm', { duration: '7 days' })] },
])(
  'asks whether it is still good for the step the server gives, and another week where it allows $most days',
  ({ most, others }) => {
    expect(
      pastDate({ stillGoodMaxDays: most })
        .ask()
        .map(({ text }) => text),
    ).toEqual([YES, ...others, t('labels.cancel')]);
  },
);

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
