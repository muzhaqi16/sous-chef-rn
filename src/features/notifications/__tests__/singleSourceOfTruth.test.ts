/**
 * The notification feed, its read state and its counts have ONE source of
 * truth on the device (spec: notification-event-sync).
 *
 * These four cases are the spec's scenarios. They are written against the
 * Apollo cache because that is where the answer is supposed to live — a second
 * store holding the same notifications is exactly what they exist to rule out.
 * Each asserts that one sequence of events produces one answer, not that a
 * particular implementation was used.
 */
import type { InMemoryCache } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import { GetNotificationsDocument } from '#features/notifications/graphql/notifications.generated';
import {
  NotificationCategory,
  NotificationStatus,
  NotificationType,
  Priority,
} from '#graphql/generated/schemaTypes';
import type { QueryDataFor } from '#/test-utils/apolloMockProvider';
import type { UseNotificationsOnLaunch_NotificationFragment } from '#features/notifications/hooks/useNotificationsOnLaunch.generated';
import { seedQuery } from '#/test-utils/apolloMockProvider';

const node = (
  id: string,
  status: NotificationStatus = NotificationStatus.Sent,
): UseNotificationsOnLaunch_NotificationFragment => ({
  __typename: 'Notification',
  id,
  type: NotificationType.CollaborationInvite,
  isAuthoredContent: false,
  priority: Priority.Normal,
  title: `Title ${id}`,
  message: `Message ${id}`,
  data: {
    __typename: 'CollaborationInviteNotificationData',
    listName: 'Groceries',
    inviterName: 'Sam',
    inviteId: `invite-${id}`,
    token: `token-${id}`,
  },
  category: NotificationCategory.Pantry,
  sentAt: `2026-08-0${id}T00:00:00.000Z`,
  expiresAt: null,
  sourceId: null,
  sourceType: null,
  pantryItemId: null,
  actionUrl: null,
  readAt:
    status === NotificationStatus.Read ? '2026-08-23T00:00:00.000Z' : null,
  status,
});

const VARS = { filter: undefined, first: 30 };

const write = (cache: InMemoryCache, ids: string[], unread: number) => {
  const data: QueryDataFor<typeof GetNotificationsDocument> = {
    __typename: 'Query',
    me: {
      __typename: 'User',
      id: 'me',
      notificationSummary: {
        __typename: 'NotificationSummary',
        id: 'me',
        unreadCount: unread,
        hasUrgent: false,
      },
      notificationsConnection: {
        __typename: 'NotificationConnection',
        edges: ids.map(id => ({
          __typename: 'NotificationEdge',
          node: node(id),
        })),
        pageInfo: {
          __typename: 'PageInfo',
          hasNextPage: false,
          endCursor: null,
        },
        totalCount: ids.length,
      },
    },
  };
  seedQuery(cache, { query: GetNotificationsDocument, variables: VARS, data });
};

// The query's own generated type is masked; these assertions reach through
// it deliberately, so the reads are shaped rather than typed.
type FeedShape = {
  me: {
    notificationSummary: { unreadCount: number };
    notificationsConnection: {
      edges: { node: { id: string; status: NotificationStatus } }[];
    };
  };
};

const read = (cache: InMemoryCache): FeedShape =>
  cache.readQuery({
    query: GetNotificationsDocument,
    variables: VARS,
  }) as unknown as FeedShape;

describe('the notification feed has one source of truth', () => {
  let cache: InMemoryCache;
  beforeEach(() => {
    cache = makeCache();
  });

  // Scenario: a real-time event arrives while the feed is on screen.
  it('a live event and the unread count describe the same set', () => {
    write(cache, ['1', '2'], 2);
    write(cache, ['1', '2', '3'], 3);

    const result = read(cache);
    expect(result.me.notificationsConnection.edges).toHaveLength(3);
    expect(result.me.notificationSummary.unreadCount).toBe(3);
  });

  // Scenario: an optimistic read is reverted.
  it('an optimistic read that is reverted restores the item and the count together', () => {
    write(cache, ['1', '2'], 2);
    const snapshot = cache.extract();

    cache.modify({
      id: cache.identify({ __typename: 'Notification', id: '1' })!,
      fields: { status: () => NotificationStatus.Read },
    });
    cache.modify({
      id: 'NotificationSummary:me',
      fields: { unreadCount: (n: number) => n - 1 },
    });
    expect(read(cache).me.notificationSummary.unreadCount).toBe(1);

    // One restore puts BOTH back, because both live in one store.
    cache.restore(snapshot);

    const after = read(cache);
    expect(after.me.notificationsConnection.edges[0]!.node.status).toBe(
      NotificationStatus.Sent,
    );
    expect(after.me.notificationSummary.unreadCount).toBe(2);
  });

  // Scenario: history is paged in after events have already arrived.
  it('history paged in after live events contains each notification once', () => {
    write(cache, ['3'], 1);
    write(cache, ['3', '2', '1'], 3);

    const ids = read(cache).me.notificationsConnection.edges.map(
      e => e.node.id,
    );
    expect(ids).toEqual(['3', '2', '1']);
    expect(new Set(ids).size).toBe(ids.length);
    expect(read(cache).me.notificationSummary.unreadCount).toBe(3);
  });

  // The property the other three rest on: writing the same notification twice
  // produces one entity, so there is nothing for two copies to disagree about.
  it('normalizes by id, so the same notification written twice is one entity', () => {
    write(cache, ['1'], 1);
    write(cache, ['1'], 1);

    const keys = Object.keys(cache.extract()).filter(k =>
      k.startsWith('Notification:'),
    );
    expect(keys).toEqual(['Notification:1']);
  });
});

/**
 * The four cases above describe what the cache does, and the cache already did
 * it — which is the point worth being precise about. The defect was never that
 * Apollo held the wrong answer; it was that a 592-line Zustand slice held a
 * second one, written from the same Apollo events and read independently. No
 * behavioural test could fail on that, because both copies were fed from the
 * same source and usually agreed.
 *
 * So the guard is structural: the notification slice may hold client state and
 * nothing else. If a server field reappears there, the second source of truth
 * is back, and this fails.
 */
describe('the notification store holds no server state', () => {
  const SERVER_STATE = [
    'notifications',
    'unreadCount',
    'urgentCount',
    'lastFetchedAt',
    'addNotification',
    'addMultipleNotifications',
    'markAsRead',
    'markAsUnread',
    'markAllAsRead',
    'removeNotification',
    'clearAll',
    'updateUnreadCount',
    'setServerNotificationCounts',
    'getUnreadNotifications',
    'getNotificationsByCategory',
    'getUrgentNotifications',
  ];

  it('declares none of the fields that mirror the server feed', () => {
    const source = require('fs').readFileSync(
      require('path').resolve(__dirname, '../store/notificationStore.ts'),
      'utf8',
    );
    const declared = SERVER_STATE.filter(name =>
      new RegExp(`^\\s+${name}\\??:`, 'm').test(source),
    );
    expect(declared).toEqual([]);
  });
});
