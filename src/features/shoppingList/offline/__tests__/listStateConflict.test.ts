import { act } from '@testing-library/react-native';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  queueDrained,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import {
  SHOPPING_LIST_TABLE,
  type ShoppingListRow,
} from '#entities/shoppingList/listRows.generated';
import { UpdateShoppingListReminderDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { ErrorCode, ListStatus } from '#graphql/generated/schemaTypes';
import { heldRow } from '#replica/useRow';
import { useSetListReminder } from '../listStateWrites';
import { ShoppingListForConflictDocument } from '../shoppingListConflict.generated';

const REMINDER = { reminderOn: '2026-12-20', isReminderEnabled: true };

/**
 * The reminder, set at version 3, waits in the queue while another member
 * renames the list to 4; sent again at 4, it lands at 5.
 */
const movedOn = () => {
  let sent = 0;
  return new EdgeServer()
    .fails(
      UpdateShoppingListReminderDocument,
      new NetworkRequestError('Network request failed'),
      { times: 1 },
    )
    .answersFrom(UpdateShoppingListReminderDocument, () =>
      ++sent === 1
        ? {
            updateShoppingListReminder: {
              __typename: 'ConflictError',
              code: ErrorCode.VersionConflict,
              message: 'stale',
            },
          }
        : {
            updateShoppingListReminder: {
              __typename: 'UpdateShoppingListReminderPayload',
              converged: false,
              shoppingList: {
                id: 'list-1',
                version: 5,
                name: 'Groceries',
                ...REMINDER,
              },
            },
          },
    )
    .answers(ShoppingListForConflictDocument, {
      shoppingList: {
        id: 'list-1',
        version: 4,
        isDefault: false,
        status: ListStatus.Active,
        completedAt: null,
        templateName: null,
        isRecurring: false,
        recurringPattern: null,
        recurringInterval: null,
        nextRecurrenceOn: null,
        isReminderEnabled: false,
        reminderOn: null,
      },
    });
};

describe('a queued reminder on a list another member changed meanwhile', () => {
  it('is sent again at the newer version, and the list shows as it ends up', async () => {
    const server = movedOn();
    const { result } = renderHookOnDevice(
      () => useSetListReminder({ fallback: 'Not saved' }),
      {
        seed: [
          anAccount({ id: 'user-1' }),
          aShoppingList({ id: 'list-1', name: 'Weekly', version: 3 }),
        ],
        link: server.link,
        realLinks: true,
      },
    );

    let stands: boolean | undefined;
    await act(async () => {
      stands = await result.current(
        'list-1',
        REMINDER.reminderOn,
        REMINDER.isReminderEnabled,
      );
    });
    await queueDrained();

    expect(stands).toBe(true);
    expect(server.requestsFor(UpdateShoppingListReminderDocument)).toEqual([
      { input: { id: 'list-1', version: 3, ...REMINDER } },
      { input: { id: 'list-1', version: 3, ...REMINDER } },
      { input: { id: 'list-1', version: 4, ...REMINDER } },
    ]);
    expect(
      heldRow<ShoppingListRow>(SHOPPING_LIST_TABLE, 'list-1'),
    ).toMatchObject({ version: 5, name: 'Groceries', ...REMINDER });
  });
});
