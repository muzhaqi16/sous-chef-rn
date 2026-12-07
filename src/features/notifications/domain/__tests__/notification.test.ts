import {
  authoredDetails,
  notificationAction,
  reminderStackIds,
  type NotificationCopyData,
} from '../notification';

const digest = (...ids: (string | null)[]): NotificationCopyData => ({
  __typename: 'ExpiryDigestNotificationData',
  itemCount: ids.length,
  items: ids.map(pantryItemId => ({
    __typename: 'NotificationPantryItem',
    name: 'Milk',
    pantryItemId,
  })),
});

describe('what an expiry reminder opens', () => {
  it("is a digest's stacks, each once", () => {
    expect(
      reminderStackIds({ data: digest('chicken', 'beef', 'chicken', null) }),
    ).toEqual(['chicken', 'beef']);
  });

  // The stack is the server's reading of the source as it is now, so the one
  // it names wins over anything in the data.
  it('is the one stack a single reminder names', () => {
    expect(reminderStackIds({ data: null, pantryItemId: 'milk' })).toEqual([
      'milk',
    ]);
  });
});

describe('what a notification asks the person to do', () => {
  it.each([
    ['HOME_INVITATION', ['milk'], 'ACCEPT_HOME_INVITE'],
    ['MEMBERSHIP_INVITE', [], 'ACCEPT_HOME_INVITE'],
    ['COLLABORATION_INVITE', [], 'ACCEPT_SHOPPING_LIST_INVITE'],
    ['EXPIRY_REMINDER', ['milk'], 'VIEW_EXPIRING_ITEMS'],
    // A reminder naming no stack has nothing for the action to act on.
    ['EXPIRY_REMINDER', [], null],
    ['LOW_STOCK', ['milk'], null],
  ] as const)('a %s naming %j asks %s', (type, stacks, action) => {
    expect(notificationAction(type, stacks)).toBe(action);
  });
});

describe('what an authored notification attaches', () => {
  it.each([
    [
      { __typename: 'AuthoredNotificationData', details: 'Bring a bag' },
      'Bring a bag',
    ],
    [{ __typename: 'AuthoredNotificationData', details: '' }, null],
    [{ __typename: 'AccountWarningNotificationData' }, null],
  ] as const)('%j attaches %s', (data, details) => {
    expect(authoredDetails(data)).toBe(details);
  });
});
