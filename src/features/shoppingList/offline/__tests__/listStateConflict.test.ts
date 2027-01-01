import { act } from '@testing-library/react-native';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  type AnswerOf,
  queueDrained,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import {
  SHOPPING_LIST_TABLE,
  type ShoppingListRow,
} from '#entities/shoppingList/listRows.generated';
import {
  CompleteShoppingListDocument,
  UpdateShoppingListDocument,
  UpdateShoppingListReminderDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { ErrorCode, ListStatus } from '#graphql/generated/schemaTypes';
import { heldRow } from '#replica/useRow';
import { useCompleteList, useSetListReminder } from '../listStateWrites';
import { useEditList } from '../listWrites';
import { ShoppingListForConflictDocument } from '../shoppingListConflict.generated';

const SETTLE = { fallback: 'Not saved' };
const REMINDER = { reminderOn: '2026-12-20', isReminderEnabled: true };
const STALE = {
  __typename: 'ConflictError',
  code: ErrorCode.VersionConflict,
  message: 'stale',
} as const;

type MovedOn = NonNullable<
  AnswerOf<typeof ShoppingListForConflictDocument>['shoppingList']
>;

/**
 * The list as another member left it, at version 4: renamed, and the default.
 * Its type is what the conflict's read selects, so it states nothing unread.
 */
const MOVED_ON: MovedOn = {
  id: 'list-1',
  version: 4,
  name: 'Groceries',
  isDefault: true,
  status: ListStatus.Active,
  completedAt: null,
  isReminderEnabled: false,
  reminderOn: null,
  currencyCode: 'USD',
  budgetAmount: null,
  targetStore: null,
  isPriceTrackingEnabled: true,
  totalPrice: null,
};

/** A server the list moved on at: what was made at version 3 is refused once. */
const movedOn = () =>
  new EdgeServer().answers(ShoppingListForConflictDocument, {
    shoppingList: MOVED_ON,
  });

type EditList = ReturnType<typeof useEditList>;

const offline = () => new NetworkRequestError('Network request failed');

/** The change under test on the list held at version 3, offline, then sent. */
const make = async (
  server: EdgeServer,
  change: (writes: {
    edit: EditList;
    setReminder: ReturnType<typeof useSetListReminder>;
    complete: ReturnType<typeof useCompleteList>['complete'];
  }) => Promise<boolean>,
) => {
  const { result } = renderHookOnDevice(
    () => ({
      edit: useEditList(),
      setReminder: useSetListReminder(SETTLE),
      complete: useCompleteList(SETTLE).complete,
    }),
    {
      seed: [
        anAccount({ id: 'user-1' }),
        aShoppingList({
          id: 'list-1',
          name: 'Weekly',
          currency: 'USD',
          version: 3,
        }),
      ],
      link: server.link,
      realLinks: true,
    },
  );
  let stands: boolean | undefined;
  await act(async () => {
    stands = await change(result.current);
  });
  await queueDrained();
  return stands;
};

const held = () => heldRow<ShoppingListRow>(SHOPPING_LIST_TABLE, 'list-1');

describe('a queued change to a list that changed elsewhere meanwhile', () => {
  it('sends a reminder again at the newer version, and the list shows as it ends up', async () => {
    let sent = 0;
    const server = movedOn()
      .fails(UpdateShoppingListReminderDocument, offline(), { times: 1 })
      .answersFrom(UpdateShoppingListReminderDocument, () =>
        ++sent === 1
          ? { updateShoppingListReminder: STALE }
          : {
              updateShoppingListReminder: {
                __typename: 'UpdateShoppingListReminderPayload',
                converged: false,
                shoppingList: { ...MOVED_ON, version: 5, ...REMINDER },
              },
            },
      );

    const stands = await make(server, ({ setReminder }) =>
      setReminder('list-1', REMINDER.reminderOn, REMINDER.isReminderEnabled),
    );

    expect(stands).toBe(true);
    expect(server.requestsFor(UpdateShoppingListReminderDocument)).toEqual([
      { input: { id: 'list-1', version: 3, ...REMINDER } },
      { input: { id: 'list-1', version: 3, ...REMINDER } },
      { input: { id: 'list-1', version: 4, ...REMINDER } },
    ]);
    expect(held()).toMatchObject({
      version: 5,
      name: 'Groceries',
      ...REMINDER,
    });
  });

  it.each<[string, (edit: EditList) => Promise<boolean>, object]>([
    [
      'its budget',
      edit => edit.setBudget('list-1', 75),
      { budgetAmount: { amount: '75', currencyCode: 'USD' } },
    ],
    [
      'its store',
      edit => edit.pickStore('list-1', { id: 'store-1', name: 'Costco' }),
      { targetStore: { id: 'store-1', name: 'Costco' } },
    ],
    [
      'its price tracking',
      edit => edit.setPriceTracking('list-1', false),
      { isPriceTrackingEnabled: false },
    ],
    [
      'its archiving',
      edit => edit.setStatus('list-1', ListStatus.Archived),
      { status: ListStatus.Archived },
    ],
  ])('sends %s again at the newer version', async (_, change, saved) => {
    let sent = 0;
    const server = movedOn()
      .fails(UpdateShoppingListDocument, offline(), { times: 1 })
      .answersFrom(UpdateShoppingListDocument, () =>
        ++sent === 1
          ? { updateShoppingList: STALE }
          : {
              updateShoppingList: {
                __typename: 'UpdateShoppingListPayload',
                converged: false,
                shoppingList: { ...MOVED_ON, version: 5, ...saved },
              },
            },
      );

    await make(server, ({ edit }) => change(edit));

    expect(
      server.requestsFor(UpdateShoppingListDocument).map(({ input }) => input),
    ).toEqual([3, 3, 4].map(version => expect.objectContaining({ version })));
    expect(held()).toMatchObject({
      version: 5,
      name: 'Groceries',
      isDefault: true,
    });
  });

  it('sends a completion again with what the shop cost', async () => {
    let sent = 0;
    const server = movedOn()
      .fails(CompleteShoppingListDocument, offline(), { times: 1 })
      .answersFrom(CompleteShoppingListDocument, () =>
        ++sent === 1
          ? { completeShoppingList: STALE }
          : {
              completeShoppingList: {
                __typename: 'CompleteShoppingListPayload',
                converged: false,
                shoppingList: {
                  ...MOVED_ON,
                  version: 5,
                  status: ListStatus.Completed,
                },
              },
            },
      );

    await make(server, ({ complete }) =>
      complete('list-1', { totalCost: { amount: 42, currencyCode: 'USD' } }),
    );

    expect(
      server
        .requestsFor(CompleteShoppingListDocument)
        .map(({ input }) => input),
    ).toEqual(
      [3, 3, 4].map(version =>
        expect.objectContaining({
          version,
          totalPrice: { amount: '42', currencyCode: 'USD' },
        }),
      ),
    );
    expect(held()).toMatchObject({
      version: 5,
      status: ListStatus.Completed,
    });
  });

  it('never sends a name over the one another member gave it', async () => {
    const server = movedOn()
      .fails(UpdateShoppingListDocument, offline(), { times: 1 })
      .answers(UpdateShoppingListDocument, { updateShoppingList: STALE });

    await make(server, ({ edit }) =>
      edit.saveDetails('list-1', { name: 'Party' }),
    );

    expect(server.requestsFor(UpdateShoppingListDocument)).toHaveLength(2);
    expect(held()).toMatchObject({ version: 4, name: 'Groceries' });
  });
});
