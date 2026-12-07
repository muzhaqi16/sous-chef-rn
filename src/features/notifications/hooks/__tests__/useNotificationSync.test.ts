import { act } from '@testing-library/react-native';
import {
  landListSeed,
  recordMock,
  renderHookWithApollo,
  seedAccount,
  type RecordedMock,
} from '#/test-utils/apolloMockProvider';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import {
  MarkNotificationAsReadDocument,
  DeleteNotificationDocument,
} from '#features/notifications/graphql/notificationMutations.generated';
import {
  BulkDeleteNotificationsDocument,
  MarkAllNotificationsAsReadDocument,
} from '#features/notifications/graphql/bulkNotificationMutations.generated';
import { heldNotificationNow as heldNotification } from '#features/notifications/offline/notificationData';
import { ErrorCode, NotificationStatus } from '#graphql/generated/schemaTypes';
import { heldReplica } from '#replica/heldReplica';
import { alertService } from '#services/alertService';
import { useNotificationStore } from '#features/notifications/store/notificationStore';
import { unreadNotificationCount } from '../useUnreadNotificationCount';
import { useNotificationSync } from '../useNotificationSync';
import { useMarkPushOpenedRead } from '../useMarkPushOpenedRead';

jest.mock('#services/errorService');

const UNREAD = NotificationStatus.Sent;
const READ = NotificationStatus.Read;

const seedRows = (rows: Array<{ id: string; status: NotificationStatus }>) => {
  landListSeed(
    rows.map(({ id, status }) => ({
      __typename: 'Notification',
      id,
      status,
      readAt: status === READ ? '2026-12-01T09:00:00Z' : null,
    })),
  );
  seedAccount({ id: 'user-1' });
};

const statusOf = (id: string) => {
  const held = heldNotification(id);
  return held && (held.isRead ? READ : UNREAD);
};
const badge = () => {
  const store = heldReplica();
  return store ? unreadNotificationCount(store) : null;
};

const refusal = (
  code: ErrorCode,
  typename: 'NotFoundError' | 'ForbiddenError',
) =>
  typename === 'NotFoundError'
    ? {
        __typename: typename,
        code,
        message: 'gone',
        resource: 'Notification',
        resourceId: 'n1',
      }
    : { __typename: typename, code, message: 'no' };

const markRead = (options: { held?: boolean } = {}) =>
  recordMock(MarkNotificationAsReadDocument, {
    ...options,
    data: {
      markNotificationAsRead: {
        __typename: 'MarkNotificationAsReadPayload',
        notification: {
          id: 'n1',
          status: READ,
          readAt: '2026-12-04T09:00:00Z',
        },
      },
    },
  });

const markReadRefused = (typename: 'NotFoundError' | 'ForbiddenError') =>
  recordMock(MarkNotificationAsReadDocument, {
    data: {
      markNotificationAsRead: refusal(
        typename === 'NotFoundError' ? ErrorCode.NotFound : ErrorCode.Forbidden,
        typename,
      ),
    },
  });

const deleteAnswered = (options: { held?: boolean } = {}) =>
  recordMock(DeleteNotificationDocument, {
    ...options,
    data: {
      deleteNotification: {
        __typename: 'DeleteNotificationPayload',
        converged: false,
      },
    },
  });

const deleteRefused = (typename: 'NotFoundError' | 'ForbiddenError') =>
  recordMock(DeleteNotificationDocument, {
    held: true,
    data: {
      deleteNotification: refusal(
        typename === 'NotFoundError' ? ErrorCode.NotFound : ErrorCode.Forbidden,
        typename,
      ),
    },
  });

const renderSync = (...mocks: RecordedMock[]) =>
  renderHookWithApollo(() => useNotificationSync(), {
    operationMocks: mocks.map(each => each.mock),
  });

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  openReplicaForSeeds();
});

afterEach(() => {
  dropReplicaForSeeds();
  jest.useRealTimers();
});

describe('useNotificationSync', () => {
  it('marks one read, and moves the badge, before the server answers', async () => {
    seedRows([
      { id: 'n1', status: UNREAD },
      { id: 'n2', status: UNREAD },
    ]);
    const answer = markRead({ held: true });
    const { result } = renderSync(answer);

    act(() => {
      void result.current.syncMarkAsRead('n1');
    });

    expect(statusOf('n1')).toBe(READ);
    expect(badge()).toBe(1);
    await drained(async () => {
      answer.release();
      await Promise.resolve();
    });
    expect(statusOf('n1')).toBe(READ);
    expect(badge()).toBe(1);
  });

  it('sends nothing for one already read', async () => {
    seedRows([{ id: 'n1', status: READ }]);
    const answer = markRead();
    const { result } = renderSync(answer);

    await drained(() => result.current.syncMarkAsRead('n1'));

    expect(answer.fired).toEqual([]);
  });

  it('puts the row and the badge back when the server refuses, and says so', async () => {
    seedRows([{ id: 'n1', status: UNREAD }]);
    const { result } = renderSync(markReadRefused('ForbiddenError'));

    await drained(() => result.current.syncMarkAsRead('n1'));

    expect(statusOf('n1')).toBe(UNREAD);
    expect(badge()).toBe(1);
    expect(alertService.alert).toHaveBeenCalledTimes(1);
  });

  it('removes one the server has deleted, with nothing shown', async () => {
    seedRows([{ id: 'n1', status: UNREAD }]);
    const { result } = renderSync(markReadRefused('NotFoundError'));

    await drained(() => result.current.syncMarkAsRead('n1'));

    expect(heldNotification('n1')).toBeNull();
    expect(badge()).toBe(0);
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('takes an unread one off the badge as it is deleted, and a read one not', async () => {
    seedRows([
      { id: 'n1', status: UNREAD },
      { id: 'n2', status: READ },
    ]);
    const { result } = renderSync(deleteAnswered(), deleteAnswered());

    await drained(() => result.current.syncDelete('n1'));
    expect(heldNotification('n1')).toBeNull();
    expect(badge()).toBe(0);

    await drained(() => result.current.syncDelete('n2'));
    expect(heldNotification('n2')).toBeNull();
    expect(badge()).toBe(0);
  });

  it('keeps one deleted that the server had already deleted', async () => {
    seedRows([{ id: 'n1', status: UNREAD }]);
    const answer = deleteRefused('NotFoundError');
    const { result } = renderSync(answer);

    await drained(async () => {
      const deleting = result.current.syncDelete('n1');
      answer.release();
      await deleting;
    });

    expect(heldNotification('n1')).toBeNull();
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('puts back a refused delete, leaving a row that landed meanwhile', async () => {
    seedRows([{ id: 'n1', status: UNREAD }]);
    const answer = deleteRefused('ForbiddenError');
    const { result } = renderSync(answer);

    await drained(async () => {
      const deleting = result.current.syncDelete('n1');
      expect(heldNotification('n1')).toBeNull();
      landListSeed({ __typename: 'Notification', id: 'n2', status: UNREAD });
      answer.release();
      await deleting;
    });

    expect(statusOf('n1')).toBe(UNREAD);
    expect(statusOf('n2')).toBe(UNREAD);
    expect(badge()).toBe(2);
  });

  it('marks every one read at once, and keeps them read once answered', async () => {
    seedRows([
      { id: 'n1', status: UNREAD },
      { id: 'n2', status: UNREAD },
      { id: 'n3', status: READ },
    ]);
    const answer = recordMock(MarkAllNotificationsAsReadDocument, {
      held: true,
      data: {
        markAllNotificationsAsRead: {
          __typename: 'MarkAllNotificationsAsReadPayload',
          summary: { total: 2 },
        },
      },
    });
    const { result } = renderSync(answer);

    act(() => {
      void result.current.syncMarkAllAsRead();
    });
    expect(badge()).toBe(0);

    await drained(async () => {
      answer.release();
      await Promise.resolve();
    });
    // The answer names no row: what stays read is what the write committed.
    expect([statusOf('n1'), statusOf('n2'), statusOf('n3')]).toEqual([
      READ,
      READ,
      READ,
    ]);
    expect(badge()).toBe(0);
  });

  it('sends no mark-all when nothing is unread', async () => {
    seedRows([{ id: 'n1', status: READ }]);
    const answer = recordMock(MarkAllNotificationsAsReadDocument, {});
    const { result } = renderSync(answer);

    await drained(() => result.current.syncMarkAllAsRead());

    expect(answer.fired).toEqual([]);
  });

  it('clears the read ones, leaving the badge', async () => {
    seedRows([
      { id: 'n1', status: READ },
      { id: 'n2', status: READ },
      { id: 'n3', status: UNREAD },
    ]);
    const answer = recordMock(BulkDeleteNotificationsDocument, {
      data: {
        bulkDeleteNotifications: {
          __typename: 'BulkDeleteNotificationsPayload',
          summary: { total: 2 },
        },
      },
    });
    const { result } = renderSync(answer);

    await drained(() => result.current.syncClearRead(['n1', 'n2']));

    expect(heldNotification('n1')).toBeNull();
    expect(heldNotification('n2')).toBeNull();
    expect(badge()).toBe(1);
  });
});

// Opened from its push, a notification is read as one opened from the list.
describe('useMarkPushOpenedRead', () => {
  it('marks read the notification a push opened, once', async () => {
    seedRows([{ id: 'n1', status: UNREAD }]);
    useNotificationStore.getState().noteOpenedFromPush('n1');

    renderHookWithApollo(() => useMarkPushOpenedRead(), {
      operationMocks: [markRead().mock],
    });
    await drainTimers();

    expect(statusOf('n1')).toBe(READ);
    expect(useNotificationStore.getState().openedFromPush).toBeNull();
  });

  // One that arrived while the app was closed is not held when its push opens.
  it('lands, read, a notification the device does not hold', async () => {
    seedRows([]);
    useNotificationStore.getState().noteOpenedFromPush('n1');

    renderHookWithApollo(() => useMarkPushOpenedRead(), {
      operationMocks: [markRead().mock],
    });
    await drainTimers();

    expect(statusOf('n1')).toBe(READ);
    expect(badge()).toBe(0);
  });
});
