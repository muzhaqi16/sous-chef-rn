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
import { anAccount } from '#/test-utils/builders/account';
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

/** Yogurt a day past its date, in packages dated as given. */
function pastDate(over: Partial<PantryItemSeed> = {}, packageDays = [-1]) {
  const server = new EdgeServer()
    .answers(UpdatePantryItemDocument, { updatePantryItem: null })
    .answers(RecordPantryStockCheckDocument, { recordPantryStockCheck: null });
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
              batches: packageDays.map((days, at) =>
                aPantryItemBatch({
                  id: `b${at}`,
                  expiresOn: day(days),
                  expiryKind: 'LABEL',
                }),
              ),
              ...over,
            }),
          ],
        }),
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

const SUGGESTED = t('stillGood.suggested', { duration: '4 days' });

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(toastService, 'success').mockImplementation();
});

it.each<{ why: string; over?: Partial<PantryItemSeed>; packages?: number[] }>([
  { why: 'one package' },
  { why: 'every package due', packages: [-1, -3] },
])('offers a few days, the suggestion and a week: $why', ({ packages }) => {
  expect(
    pastDate({}, packages)
      .ask()
      .map(({ text }) => text),
  ).toEqual(['3 days', SUGGESTED, '7 days', t('labels.cancel')]);
});

it('offers only the suggestion beside a later package, whose date it keeps', () => {
  expect(
    pastDate({}, [-1, 20])
      .ask()
      .map(({ text }) => text),
  ).toEqual([SUGGESTED, t('labels.cancel')]);
});

it('offers the day counts where the server suggested none', () => {
  expect(
    pastDate({ stillGoodStepDays: null, stillGoodKind: null })
      .ask()
      .map(({ text }) => text),
  ).toEqual(['3 days', '7 days', t('labels.cancel')]);
});

it('asks nothing while the date is ahead', () => {
  const yogurt = pastDate({ expiresOn: day(2) }, [2]);
  yogurt.ask();
  expect(yogurt.alert).not.toHaveBeenCalled();
});

it('moves the date a week on, and says so', async () => {
  const yogurt = pastDate();
  await yogurt.pick('7 days');

  expect(yogurt.stack()?.expiresOn).toBe(day(7));
  expect(yogurt.server.requestsFor(UpdatePantryItemDocument)).toEqual([
    expect.objectContaining({
      input: expect.objectContaining({ id: 'yogurt', expiresOn: day(7) }),
    }),
  ]);
  expect(yogurt.server.requestsFor(RecordPantryStockCheckDocument)).toEqual([]);
  expect(toastService.success).toHaveBeenCalledWith(
    t('stillGood.done', { name: 'Yogurt', duration: '7 days' }),
  );
});

it('records the suggestion as a stock check, moving the date by its step', async () => {
  const yogurt = pastDate();
  await yogurt.pick(SUGGESTED);

  expect(yogurt.stack()?.expiresOn).toBe(day(4));
  expect(yogurt.stack()?.expiryKind).toBe('PERISHABLE_ESTIMATE');
  expect(
    yogurt.server.requestsFor(RecordPantryStockCheckDocument),
  ).toHaveLength(1);
  expect(yogurt.server.requestsFor(UpdatePantryItemDocument)).toEqual([]);
});
