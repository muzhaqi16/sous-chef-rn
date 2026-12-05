import { act } from '@testing-library/react-native';
import { makeCache } from '#apollo/cache';
import {
  inputOf,
  type MockDataFor,
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import {
  heldList,
  holdListsInReplica,
  landLines,
  landLists,
  listLine,
  type ListLine,
  type ShoppingListNode,
} from '#/test-utils/fixtures/shoppingListFixtures';
import { attachReplicaForSeeds, landListRows } from '#/test-utils/listRowSeed';
import {
  AddItemToShoppingListDocument,
  CreateRecurringShoppingListDocument,
  CancelRecurringDocument,
  CreateShoppingListDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { ErrorCode, RecurringPattern } from '#graphql/generated/schemaTypes';
import { useRecurringShoppingList } from '../useRecurringShoppingList';
import { useStore } from '#store';

holdListsInReplica();

const LIST: ShoppingListNode = {
  __typename: 'ShoppingList',
  id: 'list-1',
  name: 'Weekly Shop',
  description: null,
  budgetAmount: null,
  tags: [],
  homeId: 'home-1',
  isRecurring: false,
  recurringPattern: null,
  recurringInterval: null,
  nextRecurringDate: null,
  version: 1,
  updatedAt: '2026-01-01T00:00:00Z',
};

/** The client the hook writes through, its writes shown in the rows. */
const renderRecurring = (mocks: ReturnType<typeof recordMock>[]) => {
  const cache = makeCache();
  attachReplicaForSeeds(cache);
  return renderHookWithApollo(() => useRecurringShoppingList(), {
    cache,
    operationMocks: mocks.map(each => each.mock),
  });
};

const recurrence = () => heldList('list-1');

describe('useRecurringShoppingList', () => {
  it('setRecurring writes the pattern optimistically; a queued (null) result keeps it and returns true', async () => {
    landLists([LIST]);
    const { result } = renderRecurring([
      recordMock(CreateRecurringShoppingListDocument, {
        data: { createRecurringShoppingList: null },
      }),
    ]);

    let resolved: boolean | undefined;
    await act(async () => {
      const promise = result.current.setRecurring(
        'list-1',
        RecurringPattern.Weekly,
        1,
      );
      expect(recurrence()?.isRecurring).toBe(true);
      expect(recurrence()?.recurringPattern).toBe(RecurringPattern.Weekly);
      expect(recurrence()?.recurringInterval).toBe(1);
      resolved = await promise;
    });

    expect(resolved).toBe(true);
    expect(recurrence()?.isRecurring).toBe(true);
  });

  it('cancelRecurring flips isRecurring off and returns true on success', async () => {
    landLists([
      {
        ...LIST,
        isRecurring: true,
        recurringPattern: RecurringPattern.Weekly,
        recurringInterval: 1,
      },
    ]);
    const { result } = renderRecurring([
      recordMock(CancelRecurringDocument, {
        data: {
          cancelRecurring: {
            __typename: 'CancelRecurringPayload',
            shoppingList: {
              __typename: 'ShoppingList',
              id: 'list-1',
              isRecurring: false,
              recurringPattern: RecurringPattern.Weekly,
              recurringInterval: 1,
              nextRecurringDate: null,
              updatedAt: '2026-01-02T00:00:00Z',
              version: 2,
            },
          },
        },
      }),
    ]);

    let resolved: boolean | undefined;
    await act(async () => {
      const promise = result.current.cancelRecurring('list-1');
      expect(recurrence()?.isRecurring).toBe(false);
      resolved = await promise;
    });

    expect(resolved).toBe(true);
  });

  describe('generateNext rolls the occurrence on the device', () => {
    const USER = {
      id: 'user-1',
      email: 'tani@example.com',
      emailVerified: true,
      onBoarded: true,
    };

    const RECURRING: ShoppingListNode = {
      ...LIST,
      isRecurring: true,
      recurringPattern: RecurringPattern.Weekly,
      recurringInterval: 1,
      nextRecurringDate: '2026-03-10T09:00:00.000Z',
    };

    const LINES: ListLine[] = [
      {
        ...listLine('src-1', 'Tomatoes', { quantity: 2 }),
        quantityInput: '2',
        category: 'Produce',
        unitName: 'pc',
        sortOrder: 'a0',
        item: { __typename: 'Item', id: 'item-1', version: 1 },
        unit: { __typename: 'Unit', id: 'unit-1' },
      },
      {
        ...listLine('src-2', 'Milk', { bought: true, quantity: 1 }),
        quantityInput: '1',
        category: 'Dairy',
        unitName: 'l',
        sortOrder: 'a1',
        item: { __typename: 'Item', id: 'item-2', version: 1 },
        unit: { __typename: 'Unit', id: 'unit-2' },
      },
    ];

    /** The list the feed has read in full, its lines with it. */
    const holdRecurring = (list: ShoppingListNode = RECURRING) => {
      landLists([list]);
      landLines('list-1', LINES);
    };

    /** Queued: the offline queue answers every write with a null payload. */
    const queuedCreate = () =>
      recordMock(CreateShoppingListDocument, {
        data: { createShoppingList: null },
      });
    const queuedAdd = () =>
      recordMock(AddItemToShoppingListDocument, {
        data: { addItemsToShoppingList: null },
      });
    // The create applies and refuses both lines it carries.
    const createRefusingLines = () =>
      recordMock(CreateShoppingListDocument, {
        dataFor: (
          variables,
        ): MockDataFor<typeof CreateShoppingListDocument> => ({
          createShoppingList: {
            __typename: 'CreateShoppingListPayload',
            shoppingList: {
              id: String(inputOf(variables).id),
              name: 'Weekly',
            },
            itemResults: [0, 1].map(index => ({
              index,
              success: false,
              item: null,
            })),
          },
        }),
      });
    const queuedSchedule = () =>
      recordMock(CreateRecurringShoppingListDocument, {
        data: { createRecurringShoppingList: null },
      });

    const generate = async (
      result: ReturnType<typeof renderRecurring>['result'],
    ) => {
      let newId: string | null = 'unset';
      await act(async () => {
        newId = await result.current.generateNext('list-1');
      });
      return newId;
    };

    beforeEach(() => {
      useStore.setState({ user: USER, apiReachable: false, isOnline: false });
    });

    afterEach(() => {
      useStore.setState({ user: null, apiReachable: true, isOnline: true });
      jest.clearAllMocks();
    });

    it('copies the list and advances the schedule, with the API unreachable', async () => {
      holdRecurring();
      const create = queuedCreate();
      const add = queuedAdd();
      const schedule = queuedSchedule();
      const { result } = renderRecurring([create, add, schedule]);

      const newId = await generate(result);

      expect(newId).toBeTruthy();
      expect(create.fired).toHaveLength(1);
      expect(create.fired[0]).toMatchObject({
        input: { id: newId, homeId: 'home-1' },
      });

      // The lines ride the create.
      expect(add.fired).toHaveLength(0);
      const added = create.fired[0] as {
        input?: { items?: Array<{ item: { itemId?: string } }> };
      };
      expect(added.input?.items?.map(i => i.item.itemId)).toEqual([
        'item-1',
        'item-2',
      ]);

      // One week on from the roll, sent through the same mutation that sets a
      // schedule in the first place.
      const advanced = schedule.fired[0] as {
        input?: {
          id?: string;
          recurringPattern?: string;
          recurringInterval?: number;
          nextRecurringDate?: string;
        };
      };
      expect(advanced.input?.id).toBe('list-1');
      expect(advanced.input?.recurringPattern).toBe(RecurringPattern.Weekly);
      expect(advanced.input?.recurringInterval).toBe(1);
      const moved = new Date(advanced.input?.nextRecurringDate ?? 0).getTime();
      expect(moved - Date.now()).toBeGreaterThan(6 * 24 * 60 * 60 * 1000);

      // The pointer moved on the device too, and the copy is there, before any
      // server answer.
      expect(recurrence()?.nextRecurringDate).not.toBe(
        RECURRING.nextRecurringDate,
      );
      expect(heldList(newId ?? '')).not.toBeNull();
    });

    it('refuses a list that does not repeat, without writing anything', async () => {
      holdRecurring({ ...RECURRING, isRecurring: false });
      const create = queuedCreate();
      const schedule = queuedSchedule();
      const { result } = renderRecurring([create, schedule]);

      expect(await generate(result)).toBeNull();
      expect(create.fired).toHaveLength(0);
      expect(schedule.fired).toHaveLength(0);
    });

    it('refuses a list the device does not hold, without writing anything', async () => {
      const create = queuedCreate();
      const schedule = queuedSchedule();
      const { result } = renderRecurring([create, schedule]);

      expect(await generate(result)).toBeNull();
      expect(create.fired).toHaveLength(0);
      expect(schedule.fired).toHaveLength(0);
    });

    it('creates nothing and keeps the date when the device holds only part of the list', async () => {
      // Its row has landed, but the feed has not read it in full.
      landListRows([{ table: 'shopping_list', row: RECURRING }]);
      const create = queuedCreate();
      const schedule = queuedSchedule();
      const { result } = renderRecurring([create, schedule]);

      expect(await generate(result)).toBeNull();
      expect(create.fired).toHaveLength(0);
      expect(schedule.fired).toHaveLength(0);
      expect(recurrence()?.nextRecurringDate).toBe(RECURRING.nextRecurringDate);
    });

    it('puts the pointer back when the server refuses to advance it', async () => {
      holdRecurring();
      const refusedSchedule = recordMock(CreateRecurringShoppingListDocument, {
        data: {
          createRecurringShoppingList: {
            __typename: 'ForbiddenError',
            code: ErrorCode.Forbidden,
          },
        },
      });
      const { result } = renderRecurring([
        queuedCreate(),
        queuedAdd(),
        refusedSchedule,
      ]);

      await generate(result);

      // A refusal resolves as data, not a throw; the advanced date must not stand.
      expect(refusedSchedule.fired).toHaveLength(1);
      expect(recurrence()?.nextRecurringDate).toBe(RECURRING.nextRecurringDate);
    });

    it('advances the pointer when some copied lines are refused', async () => {
      holdRecurring();
      const create = createRefusingLines();
      const schedule = queuedSchedule();
      const { result } = renderRecurring([create, schedule]);

      // The list for this occurrence exists; only its lines were refused.
      expect(await generate(result)).not.toBeNull();
      expect(create.fired).toHaveLength(1);
      expect(schedule.fired).toHaveLength(1);
      expect(recurrence()?.nextRecurringDate).not.toBe(
        RECURRING.nextRecurringDate,
      );
    });

    it('rolls the following occurrence on a second generate after a partly refused roll', async () => {
      holdRecurring();
      const schedule = queuedSchedule();
      const { result } = renderRecurring([createRefusingLines(), schedule]);

      await generate(result);
      await generate(result);

      const rolledTo = (
        schedule.fired as Array<{ input: { nextRecurringDate: string } }>
      ).map(fired => fired.input.nextRecurringDate);
      expect(rolledTo).toHaveLength(2);
      const [first, second] = rolledTo;
      expect(new Date(second ?? '').getTime()).toBeGreaterThan(
        new Date(first ?? '').getTime(),
      );
    });

    it('keeps the pointer when the list repeats without a pattern to advance by', async () => {
      holdRecurring({
        ...RECURRING,
        recurringPattern: null,
        recurringInterval: null,
      });
      const create = queuedCreate();
      const schedule = queuedSchedule();
      const { result } = renderRecurring([create, queuedAdd(), schedule]);

      await generate(result);

      expect(create.fired).toHaveLength(1);
      expect(schedule.fired).toHaveLength(0);
    });
  });
});
