import { gql } from '@apollo/client';
import {
  renderHookWithApollo,
  seedCache,
} from '#/test-utils/apolloMockProvider';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import {
  UpdateShoppingListReminderDocument,
  DeleteShoppingListReminderDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { useShoppingListReminder } from '../useShoppingListReminder';

const LIST_FRAGMENT = gql`
  fragment useShoppingListReminder_list on ShoppingList {
    id
    reminderEnabled
    reminderDate
    version
    updatedAt
  }
`;

const LIST = {
  __typename: 'ShoppingList',
  id: 'list-1',
  reminderEnabled: false,
  reminderDate: null,
  version: 1,
  updatedAt: '2026-01-01T00:00:00Z',
};

const readReminder = (cache: ReturnType<typeof seedCache>) =>
  cache.readFragment<{ reminderEnabled: boolean; reminderDate: string | null }>(
    {
      id: cache.identify({ __typename: 'ShoppingList', id: 'list-1' }),
      fragment: LIST_FRAGMENT,
      fragmentName: 'useShoppingListReminder_list',
      optimistic: true,
    },
  );

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useShoppingListReminder', () => {
  it('setReminder writes the date optimistically; a queued (null) result keeps it and returns true', async () => {
    const cache = seedCache([LIST]);
    const { result } = renderHookWithApollo(() => useShoppingListReminder(), {
      cache,
      operationMocks: [
        {
          request: {
            query: UpdateShoppingListReminderDocument,
            variables: () => true,
          },
          result: { data: { updateShoppingListReminder: null } },
        },
      ],
    });

    let resolved: boolean | undefined;
    await drained(async () => {
      const promise = result.current.setReminder(
        'list-1',
        '2026-02-01T09:00:00.000Z',
      );
      expect(readReminder(cache)?.reminderEnabled).toBe(true);
      expect(readReminder(cache)?.reminderDate).toBe(
        '2026-02-01T09:00:00.000Z',
      );
      resolved = await promise;
    });

    expect(resolved).toBe(true);
    expect(readReminder(cache)?.reminderEnabled).toBe(true);
  });

  // The list query that loaded the row may not have selected the reminder
  // fields; a patch that read the whole fragment first wrote nothing then.
  it('writes the reminder onto a list cached without the reminder fields', async () => {
    const { reminderEnabled, reminderDate, ...withoutReminder } = LIST;
    const cache = seedCache([withoutReminder]);
    const { result } = renderHookWithApollo(() => useShoppingListReminder(), {
      cache,
      operationMocks: [
        {
          request: {
            query: UpdateShoppingListReminderDocument,
            variables: () => true,
          },
          result: { data: { updateShoppingListReminder: null } },
        },
      ],
    });

    await drained(() =>
      result.current.setReminder('list-1', '2026-02-01T09:00:00.000Z'),
    );

    expect(readReminder(cache)).toMatchObject({
      reminderEnabled: true,
      reminderDate: '2026-02-01T09:00:00.000Z',
    });
  });

  it('clearReminder flips the flag off and nulls the date, returning true on success', async () => {
    const cache = seedCache([
      {
        ...LIST,
        reminderEnabled: true,
        reminderDate: '2026-02-01T09:00:00.000Z',
      },
    ]);
    const { result } = renderHookWithApollo(() => useShoppingListReminder(), {
      cache,
      operationMocks: [
        {
          request: {
            query: DeleteShoppingListReminderDocument,
            variables: () => true,
          },
          result: {
            data: {
              deleteShoppingListReminder: {
                __typename: 'DeleteShoppingListReminderPayload',
                shoppingList: {
                  id: 'list-1',
                  reminderEnabled: false,
                  reminderDate: null,
                  updatedAt: '2026-01-02T00:00:00Z',
                  version: 2,
                },
              },
            },
          },
        },
      ],
    });

    let resolved: boolean | undefined;
    await drained(async () => {
      const promise = result.current.clearReminder('list-1');
      expect(readReminder(cache)?.reminderEnabled).toBe(false);
      expect(readReminder(cache)?.reminderDate).toBeNull();
      resolved = await promise;
    });

    expect(resolved).toBe(true);
  });

  it('setReminder reverts and returns false on a rejection', async () => {
    const cache = seedCache([LIST]);
    const { result } = renderHookWithApollo(() => useShoppingListReminder(), {
      cache,
      operationMocks: [
        {
          request: {
            query: UpdateShoppingListReminderDocument,
            variables: () => true,
          },
          result: {
            data: {
              updateShoppingListReminder: {
                __typename: 'ValidationError',
                code: 'VALIDATION_FAILED',
                message: 'bad date',
                issues: [{ path: 'reminderDate' }],
              },
            },
          },
        },
      ],
    });

    let resolved: boolean | undefined;
    resolved = await drained(() =>
      result.current.setReminder('list-1', '2026-02-01T09:00:00.000Z'),
    );

    expect(resolved).toBe(false);
    await drainTimers();
    expect(readReminder(cache)?.reminderEnabled).toBe(false);
    expect(readReminder(cache)?.reminderDate).toBeNull();
  });
});
