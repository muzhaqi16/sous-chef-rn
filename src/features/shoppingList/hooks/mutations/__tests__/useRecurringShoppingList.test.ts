import { act } from '@testing-library/react-native';
import { daysBetweenKeys } from '#domain/dateKey';
import { todayKey } from '#utils/dateUtils';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import {
  aListLine,
  aShoppingList,
  type ShoppingListSeed,
} from '#/test-utils/builders/shoppingList';
import {
  AddItemToShoppingListDocument,
  UpdateShoppingListRecurrenceDocument,
  CreateShoppingListDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { ErrorCode, RecurringPattern } from '#graphql/generated/schemaTypes';
import { translateIn, type TranslationKey } from '#i18n';
import { toastService } from '#services/toastService';
import { isRecord } from '#utils/isRecord';
import { useShoppingListDetails } from '../../useShoppingListDetails';
import { useRecurringShoppingList } from '../useRecurringShoppingList';

const t = translateIn('shoppingList');

const NEXT = '2099-03-10';

/** The person's list, due again every week, in the Family home. */
const WEEKLY: ShoppingListSeed = {
  id: 'list-1',
  name: 'Weekly Shop',
  home: { id: 'home-1', name: 'Family' },
  repeats: { pattern: RecurringPattern.Weekly, interval: 1, next: NEXT },
  lines: [
    aListLine({ id: 'src-1', name: 'Tomatoes', itemId: 'item-1' }),
    aListLine({ id: 'src-2', name: 'Milk', itemId: 'item-2', bought: true }),
  ],
};

/** The recurring hook, beside when the list is next due as the device holds it. */
function useRolling() {
  const recurring = useRecurringShoppingList();
  const { shoppingList } = useShoppingListDetails('list-1');
  return { ...recurring, next: shoppingList?.nextRecurringDate };
}

/** A server that takes each create and schedule as the offline queue does. */
const queuing = () =>
  new EdgeServer()
    .answers(CreateShoppingListDocument, { createShoppingList: null })
    .answers(UpdateShoppingListRecurrenceDocument, {
      updateShoppingListRecurrence: null,
    });

const holding = (device: readonly Seed[], server = queuing()) => {
  const { result } = renderHookOnDevice(useRolling, {
    seed: [anAccount({ id: 'u1' }), ...device],
    link: server.link,
  });
  return { result, server };
};

const generate = (result: { current: ReturnType<typeof useRolling> }) =>
  act(() => result.current.generateNext('list-1'));

/** The next date each schedule sent states, oldest first. */
const advancedTo = (server: EdgeServer) =>
  server
    .requestsFor(UpdateShoppingListRecurrenceDocument)
    .map(({ input }) =>
      isRecord(input) && typeof input.nextRecurrenceOn === 'string'
        ? input.nextRecurrenceOn
        : null,
    );

beforeEach(() => {
  jest.clearAllMocks();
});

describe('a schedule set on a list', () => {
  it('shows and sends the day its first list is due, one period from today', async () => {
    const { result, server } = holding([
      aShoppingList({ ...WEEKLY, repeats: undefined }),
    ]);

    await act(() =>
      result.current.setRecurring('list-1', RecurringPattern.Weekly, 1),
    );

    expect(daysBetweenKeys(todayKey(), result.current.next ?? '')).toBe(7);
    expect(advancedTo(server)).toEqual([result.current.next]);
  });
});

describe('the next list of a repeating one', () => {
  it('copies the list with its lines in one create, and moves its next date a week on', async () => {
    const { result, server } = holding([aShoppingList(WEEKLY)]);

    const made = await generate(result);

    expect(server.requestsFor(CreateShoppingListDocument)).toMatchObject([
      {
        input: {
          id: made,
          homeId: 'home-1',
          items: [
            { item: { itemId: 'item-1' } },
            { item: { itemId: 'item-2' } },
          ],
        },
      },
    ]);
    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([]);
    expect(
      server.requestsFor(UpdateShoppingListRecurrenceDocument),
    ).toMatchObject([
      {
        input: {
          id: 'list-1',
          recurringPattern: RecurringPattern.Weekly,
          recurringInterval: 1,
        },
      },
    ]);
    const [movedTo] = advancedTo(server);
    expect(daysBetweenKeys(todayKey(), movedTo ?? '')).toBe(7);
    expect(result.current.next).toBe(movedTo);
  });

  it.each<[string, readonly Seed[], TranslationKey<'shoppingList'>]>([
    [
      'does not repeat',
      [aShoppingList({ ...WEEKLY, repeats: undefined })],
      'shoppingListScreens.notRecurring',
    ],
    ['is not on the device', [], 'shoppingListScreens.copySourceNotLoaded'],
    [
      'is held only in part',
      [aShoppingList({ ...WEEKLY, readInFull: false })],
      'shoppingListScreens.copySourceNotLoaded',
    ],
  ])(
    'is not made, and nothing is written, when the list %s',
    async (_label, device, said) => {
      const { result, server } = holding(device);

      expect(await generate(result)).toBeNull();
      expect(server.requestsFor(CreateShoppingListDocument)).toEqual([]);
      expect(server.requestsFor(UpdateShoppingListRecurrenceDocument)).toEqual(
        [],
      );
      expect(toastService.error).toHaveBeenCalledWith(t(said));
    },
  );

  it('puts the next date back when the server refuses to move it', async () => {
    const { result, server } = holding(
      [aShoppingList(WEEKLY)],
      new EdgeServer()
        .answers(CreateShoppingListDocument, { createShoppingList: null })
        .answers(UpdateShoppingListRecurrenceDocument, {
          updateShoppingListRecurrence: {
            __typename: 'ForbiddenError',
            code: ErrorCode.Forbidden,
          },
        }),
    );

    await generate(result);

    expect(advancedTo(server)).toHaveLength(1);
    expect(result.current.next).toBe(NEXT);
  });

  // The occurrence is the list, not its lines: holding the date would roll
  // the same occurrence twice.
  it('moves the next date on when the copy’s lines are refused, and rolls again after', async () => {
    const { result, server } = holding(
      [aShoppingList(WEEKLY)],
      queuing().answers(CreateShoppingListDocument, {
        createShoppingList: {
          __typename: 'CreateShoppingListPayload',
          shoppingList: { id: 'list-2', name: 'Weekly Shop' },
          itemResults: [0, 1].map(index => ({
            index,
            didSucceed: false,
            item: null,
          })),
        },
      }),
    );

    expect(await generate(result)).toBe('list-2');
    await generate(result);

    const moved = advancedTo(server);
    expect(moved).toHaveLength(2);
    expect(result.current.next).toBe(moved.at(-1));
  });

  it('copies a list repeating on no stated schedule, keeping its next date', async () => {
    const { result, server } = holding([
      aShoppingList({
        ...WEEKLY,
        repeats: { pattern: null, interval: null, next: NEXT },
      }),
    ]);

    expect(await generate(result)).toEqual(expect.any(String));
    expect(server.requestsFor(CreateShoppingListDocument)).toHaveLength(1);
    expect(advancedTo(server)).toEqual([]);
    expect(result.current.next).toBe(NEXT);
  });
});
