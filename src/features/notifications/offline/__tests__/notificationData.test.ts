import { act, renderHook } from '@testing-library/react-native';
import { landListSeed } from '#/test-utils/apolloMockProvider';
import { anAccount } from '#/test-utils/builders/account';
import { aNotification } from '#/test-utils/builders/notification';
import { seedDevice } from '#/test-utils/builders/seed';
import {
  heldNotificationNow,
  useHeldNotification,
  useNotificationFeed,
} from '../notificationData';

const reminder = {
  __typename: 'ExpiryReminderNotificationData',
  itemName: 'Milk',
  daysUntilExpiry: 1,
  expiresOn: '2026-01-06',
  isMultiBatch: false,
  batchOpenedAt: null,
  batchAddedAt: null,
} as const;

describe('notification data', () => {
  it('reads a notification in the app’s terms', () => {
    seedDevice(
      aNotification({
        id: 'n1',
        type: 'EXPIRY_REMINDER',
        category: 'PANTRY',
        priority: 'URGENT',
        data: reminder,
        sentAt: '2026-01-05T09:00:00.000Z',
        sourceId: 'batch-9',
        pantryItemId: 'stack-9',
      }),
    );

    const { result } = renderHook(() => useHeldNotification('n1'));

    expect(result.current).toEqual({
      id: 'n1',
      type: 'EXPIRY_REMINDER',
      category: 'PANTRY',
      priority: 'URGENT',
      isAuthoredContent: false,
      title: null,
      message: null,
      data: reminder,
      isTest: false,
      details: null,
      sentAt: '2026-01-05T09:00:00.000Z',
      sourceId: 'batch-9',
      pantryItemId: 'stack-9',
      isRead: false,
      action: 'VIEW_EXPIRING_ITEMS',
    });
  });

  // A null stack leaves the action nothing to act on.
  it('offers no action on a reminder that names no stack', () => {
    seedDevice(
      aNotification({ id: 'n1', type: 'EXPIRY_REMINDER', data: reminder }),
    );

    expect(heldNotificationNow('n1')?.action).toBeNull();
  });

  it('reads an authored notification’s words and details, and a test', () => {
    seedDevice(
      aNotification({
        id: 'note',
        type: 'ACCOUNT_WARNING',
        authored: { title: 'Heads up', message: 'Maintenance tonight' },
        data: { __typename: 'AuthoredNotificationData', details: 'Back by 2' },
      }),
      aNotification({
        id: 'test',
        data: { __typename: 'TestNotificationData', requestedAt: 'now' },
      }),
    );

    expect(heldNotificationNow('note')).toMatchObject({
      isAuthoredContent: true,
      title: 'Heads up',
      message: 'Maintenance tonight',
      details: 'Back by 2',
      isTest: false,
    });
    expect(heldNotificationNow('test')?.isTest).toBe(true);
  });

  // The server counts only PENDING and SENT as unread; any other status is
  // settled, whatever `readAt` says.
  it.each([
    ['PENDING', false],
    ['SENT', false],
    ['READ', true],
    ['CLICKED', true],
    ['DISMISSED', true],
    ['EXPIRED', true],
    ['FAILED', true],
  ])('reads a %s notification as read: %s', (status, read) => {
    seedDevice(aNotification({ id: 'n1' }));
    landListSeed({
      __typename: 'Notification',
      id: 'n1',
      status,
      readAt: null,
    });

    expect(heldNotificationNow('n1')?.isRead).toBe(read);
  });

  it('reads a notification with no group as a system one', () => {
    seedDevice(aNotification({ id: 'n1' }));
    landListSeed({ __typename: 'Notification', id: 'n1', category: null });

    expect(heldNotificationNow('n1')?.category).toBe('SYSTEM');
  });

  it('lists the feed newest first, narrowed to a group', () => {
    seedDevice(
      anAccount(),
      aNotification({ id: 'old', sentAt: '2026-01-01T09:00:00.000Z' }),
      aNotification({
        id: 'list',
        category: 'SHOPPING',
        sentAt: '2026-01-02T09:00:00.000Z',
      }),
      aNotification({ id: 'new', sentAt: '2026-01-03T09:00:00.000Z' }),
    );

    const all = renderHook(() => useNotificationFeed(null)).result.current;
    const pantry = renderHook(() => useNotificationFeed('PANTRY')).result
      .current;

    expect(all.notifications.map(n => n.id)).toEqual(['new', 'list', 'old']);
    expect(pantry.notifications.map(n => n.id)).toEqual(['new', 'old']);
    expect(all.held).toBe(true);
  });

  it('says the feed is not held until the account is read whole', () => {
    seedDevice(aNotification({ id: 'n1' }));

    const { result } = renderHook(() => useNotificationFeed(null));

    expect(result.current.held).toBe(false);
  });

  it('follows a notification read, and keeps each other one’s value', () => {
    seedDevice(
      aNotification({ id: 'a', sentAt: '2026-01-02T09:00:00.000Z' }),
      aNotification({ id: 'b', sentAt: '2026-01-01T09:00:00.000Z' }),
    );
    const { result, rerender } = renderHook(() => useNotificationFeed(null));
    rerender({});
    const [first] = result.current.notifications;

    act(() => {
      seedDevice(
        aNotification({
          id: 'b',
          sentAt: '2026-01-01T09:00:00.000Z',
          read: true,
        }),
      );
    });

    const [kept, changed] = result.current.notifications;
    expect(kept).toBe(first);
    expect(changed?.isRead).toBe(true);
  });
});
