import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aNotification } from '#/test-utils/builders/notification';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import {
  MarkNotificationAsReadDocument,
  DeleteNotificationDocument,
} from '#features/notifications/graphql/notificationMutations.generated';
import {
  BulkDeleteNotificationsDocument,
  MarkAllNotificationsAsReadDocument,
} from '#features/notifications/graphql/bulkNotificationMutations.generated';
import { alertService } from '#services/alertService';
import { useNotificationStore } from '#features/notifications/store/notificationStore';
import { useNotificationHistory } from '../useNotificationHistory';
import { useUnreadNotificationCount } from '../useUnreadNotificationCount';
import { useNotificationSync } from '../useNotificationSync';
import { useMarkPushOpenedRead } from '../useMarkPushOpenedRead';

const unread = (id: string) => aNotification({ id });
const read = (id: string) => aNotification({ id, read: true });
/** After a notification of the builder's was first sent. */
const UPDATED_AT = '2026-01-06T12:00:00.000Z';

// How the server refuses a write on a notification another device deleted,
// and on one this account may not change.
const gone = {
  __typename: 'NotFoundError',
  code: 'NOT_FOUND',
  message: 'gone',
  resource: 'Notification',
  resourceId: 'n1',
} as const;
const forbidden = {
  __typename: 'ForbiddenError',
  code: 'FORBIDDEN',
  message: 'no',
} as const;

const readAnswer = {
  markNotificationAsRead: {
    __typename: 'MarkNotificationAsReadPayload',
    notification: { __typename: 'Notification', id: 'n1', status: 'READ' },
  },
} as const;

const deleteAnswer = {
  deleteNotification: {
    __typename: 'DeleteNotificationPayload',
    converged: false,
  },
} as const;

/** The actions over the account's notifications, beside the feed and badge. */
const openNotifications = (server: EdgeServer, ...seed: Seed[]) =>
  renderHookOnDevice(
    () => {
      const feed = useNotificationHistory(null).notifications;
      return {
        ...useNotificationSync(),
        badge: useUnreadNotificationCount(),
        readOf: (id: string) => feed.find(each => each.id === id)?.isRead,
      };
    },
    { seed: [anAccount({ id: 'user-1' }), ...seed], link: server.link },
  );

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useNotificationSync', () => {
  it('marks one read, and moves the badge, before the server answers', async () => {
    const server = new EdgeServer()
      .answers(MarkNotificationAsReadDocument, readAnswer)
      .holds(MarkNotificationAsReadDocument);
    const { result } = openNotifications(server, unread('n1'), unread('n2'));

    act(() => {
      void result.current.syncMarkAsRead('n1');
    });

    expect(result.current.readOf('n1')).toBe(true);
    expect(result.current.badge).toBe(1);
    await server.release();
    expect(result.current.readOf('n1')).toBe(true);
    expect(result.current.badge).toBe(1);
  });

  it('sends nothing for one already read', async () => {
    const server = new EdgeServer();
    const { result } = openNotifications(server, read('n1'));

    await act(() => result.current.syncMarkAsRead('n1'));

    expect(server.requestsFor(MarkNotificationAsReadDocument)).toEqual([]);
  });

  it('puts the row and the badge back when the server refuses, and says so', async () => {
    const server = new EdgeServer().answers(MarkNotificationAsReadDocument, {
      markNotificationAsRead: forbidden,
    });
    const { result } = openNotifications(server, unread('n1'));

    await act(() => result.current.syncMarkAsRead('n1'));

    expect(result.current.readOf('n1')).toBe(false);
    expect(result.current.badge).toBe(1);
    expect(alertService.alert).toHaveBeenCalledTimes(1);
  });

  it('removes one the server has deleted, with nothing shown', async () => {
    const server = new EdgeServer().answers(MarkNotificationAsReadDocument, {
      markNotificationAsRead: gone,
    });
    const { result } = openNotifications(server, unread('n1'));

    await act(() => result.current.syncMarkAsRead('n1'));

    expect(result.current.readOf('n1')).toBeUndefined();
    expect(result.current.badge).toBe(0);
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('takes an unread one off the badge as it is deleted, and a read one not', async () => {
    const server = new EdgeServer().answers(
      DeleteNotificationDocument,
      deleteAnswer,
    );
    const { result } = openNotifications(server, unread('n1'), read('n2'));

    await act(() => result.current.syncDelete('n1'));
    expect(result.current.readOf('n1')).toBeUndefined();
    expect(result.current.badge).toBe(0);

    await act(() => result.current.syncDelete('n2'));
    expect(result.current.readOf('n2')).toBeUndefined();
    expect(result.current.badge).toBe(0);
  });

  it('keeps one deleted that the server had already deleted', async () => {
    const server = new EdgeServer().answers(DeleteNotificationDocument, {
      deleteNotification: gone,
    });
    const { result } = openNotifications(server, unread('n1'));

    await act(() => result.current.syncDelete('n1'));

    expect(result.current.readOf('n1')).toBeUndefined();
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('puts back a refused delete, leaving a row that landed meanwhile', async () => {
    const server = new EdgeServer()
      .answers(DeleteNotificationDocument, {
        deleteNotification: forbidden,
      })
      .holds(DeleteNotificationDocument);
    const { result } = openNotifications(server, unread('n1'));

    let deleting: Promise<void> = Promise.resolve();
    act(() => {
      deleting = result.current.syncDelete('n1');
    });
    expect(result.current.readOf('n1')).toBeUndefined();
    act(() => {
      seedDevice(unread('n2'));
    });
    await server.release();
    await act(() => deleting);

    expect(result.current.readOf('n1')).toBe(false);
    expect(result.current.readOf('n2')).toBe(false);
    expect(result.current.badge).toBe(2);
  });

  // The server leaves one it has updated since the copy the person saw.
  it('leaves one updated as its delete is sent, as the server does', async () => {
    const server = new EdgeServer()
      .answers(DeleteNotificationDocument, deleteAnswer)
      .holds(DeleteNotificationDocument);
    const { result } = openNotifications(server, unread('n1'));

    let deleting: Promise<void> = Promise.resolve();
    act(() => {
      deleting = result.current.syncDelete('n1');
    });
    expect(result.current.readOf('n1')).toBeUndefined();
    act(() => {
      seedDevice(aNotification({ id: 'n1', sentAt: UPDATED_AT }));
    });
    await server.release();
    await act(() => deleting);

    expect(result.current.readOf('n1')).toBe(false);
    expect(result.current.badge).toBe(1);
  });

  it('marks every one read at once, and keeps them read once answered', async () => {
    const server = new EdgeServer()
      .answers(MarkAllNotificationsAsReadDocument, {
        markAllNotificationsAsRead: {
          __typename: 'MarkAllNotificationsAsReadPayload',
          summary: { totalCount: 2 },
        },
      })
      .holds(MarkAllNotificationsAsReadDocument);
    const { result } = openNotifications(
      server,
      unread('n1'),
      unread('n2'),
      read('n3'),
    );

    act(() => {
      void result.current.syncMarkAllAsRead();
    });
    expect(result.current.badge).toBe(0);

    await server.release();
    // The answer names no row: what stays read is what the write committed.
    expect(['n1', 'n2', 'n3'].map(result.current.readOf)).toEqual([
      true,
      true,
      true,
    ]);
    expect(result.current.badge).toBe(0);
  });

  it('sends no mark-all when nothing is unread', async () => {
    const server = new EdgeServer();
    const { result } = openNotifications(server, read('n1'));

    await act(() => result.current.syncMarkAllAsRead());

    expect(server.requestsFor(MarkAllNotificationsAsReadDocument)).toEqual([]);
  });

  it('clears the read ones, leaving the badge', async () => {
    const server = new EdgeServer().answers(BulkDeleteNotificationsDocument, {
      bulkDeleteNotifications: {
        __typename: 'BulkDeleteNotificationsPayload',
        summary: { totalCount: 2 },
      },
    });
    const { result } = openNotifications(
      server,
      read('n1'),
      read('n2'),
      unread('n3'),
    );

    await act(() => result.current.syncClearRead(['n1', 'n2']));

    expect(result.current.readOf('n1')).toBeUndefined();
    expect(result.current.readOf('n2')).toBeUndefined();
    expect(result.current.badge).toBe(1);
  });

  it('clears more than the API takes in one delete in several', async () => {
    const server = new EdgeServer().answers(BulkDeleteNotificationsDocument, {
      bulkDeleteNotifications: {
        __typename: 'BulkDeleteNotificationsPayload',
        summary: { totalCount: 100 },
      },
    });
    const ids = Array.from({ length: 101 }, (_, at) => `n${at}`);
    const { result } = openNotifications(server, ...ids.map(read));

    await act(() => result.current.syncClearRead(ids));

    expect(server.requestsFor(BulkDeleteNotificationsDocument)).toEqual([
      { input: { ids: ids.slice(0, 100) } },
      { input: { ids: ids.slice(100) } },
    ]);
    expect(ids.map(result.current.readOf)).toEqual(ids.map(() => undefined));
  });
});

// Opened from its push, a notification is read as one opened from the list.
describe('useMarkPushOpenedRead', () => {
  const openFromPush = (...seed: Seed[]) => {
    const server = new EdgeServer().answers(
      MarkNotificationAsReadDocument,
      readAnswer,
    );
    useNotificationStore.getState().noteOpenedFromPush('n1');
    const { result } = renderHookOnDevice(
      () => {
        useMarkPushOpenedRead();
        const feed = useNotificationHistory(null).notifications;
        return {
          badge: useUnreadNotificationCount(),
          readOf: (id: string) => feed.find(each => each.id === id)?.isRead,
        };
      },
      { seed: [anAccount({ id: 'user-1' }), ...seed], link: server.link },
    );
    return {
      result,
      server,
      answered: server.answered(MarkNotificationAsReadDocument),
    };
  };

  // Held as read, it may be so only until a read of its older copy is answered.
  it.each([
    ['unread', unread('n1')],
    ['read', read('n1')],
  ])('marks read, once, one a push opened that is held %s', async (_, held) => {
    const { result, server, answered } = openFromPush(held);

    await answered;

    // No date: the push may be newer than the copy the device holds.
    expect(server.requestsFor(MarkNotificationAsReadDocument)).toEqual([
      { input: { id: 'n1' } },
    ]);
    expect(result.current.readOf('n1')).toBe(true);
    expect(useNotificationStore.getState().openedFromPush).toBeNull();
  });

  // One that arrived while the app was closed is not held when its push opens.
  it('lands, read, a notification the device does not hold', async () => {
    const { result, answered } = openFromPush();

    await answered;

    expect(result.current.readOf('n1')).toBe(true);
    expect(result.current.badge).toBe(0);
  });
});
