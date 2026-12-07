/**
 * The account's notifications as the app reads them: its rows mapped to the
 * notification feature's `Notification`.
 */
import { desc, eq } from 'drizzle-orm';
import { feedEngine } from '#apollo/feed/feedEngine';
import { useAccountHeld } from '#entities/user/accountRow';
import {
  NOTIFICATION_TABLE,
  notificationRows,
  type NotificationRow,
} from '#entities/user/accountRows.generated';
import { onNotificationsArrived as onRowsArrived } from '#entities/user/notificationArrivals';
import { heldReplica } from '#replica/heldReplica';
import { mapRows, NO_MAPPED_ROWS, type MappedRows } from '#replica/mapRows';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';
import { heldRow, useRow } from '#replica/useRow';
import {
  authoredDetails,
  notificationAction,
  reminderStackIds,
  type Notification,
  type NotificationCategory,
} from '#features/notifications/domain/notification';
import { UNREAD_STATUSES } from './unreadStatuses';

const toNotification = (row: NotificationRow): Notification => ({
  id: row.id,
  type: row.type,
  category: row.category ?? 'SYSTEM',
  priority: row.priority,
  isAuthoredContent: row.isAuthoredContent,
  title: row.title,
  message: row.message,
  data: row.data,
  isTest: row.data.__typename === 'TestNotificationData',
  details: authoredDetails(row.data),
  sentAt: row.sentAt,
  sourceId: row.sourceId,
  pantryItemId: row.pantryItemId,
  isRead: !UNREAD_STATUSES.includes(row.status),
  action: notificationAction(row.type, reminderStackIds(row)),
});

const readFeed = (
  store: RowStore,
  category: NotificationCategory | null,
  previous: MappedRows<Notification> | undefined,
): MappedRows<Notification> =>
  mapRows(
    rowDb(store)
      .select()
      .from(notificationRows)
      .where(category ? eq(notificationRows.category, category) : undefined)
      .orderBy(desc(notificationRows.sentAt))
      .all(),
    previous,
    toNotification,
  );

/**
 * The notifications the device holds, newest first; a category narrows them.
 * The device holds every one the server keeps once `held`.
 */
export function useNotificationFeed(category: NotificationCategory | null): {
  readonly notifications: readonly Notification[];
  readonly held: boolean;
} {
  const feed = useTableRead<MappedRows<Notification>>(
    heldReplica(),
    NOTIFICATION_TABLE.name,
    `feed:${category ?? 'all'}`,
    (store, previous) => readFeed(store, category, previous),
    NO_MAPPED_ROWS,
  );
  return { notifications: feed.values, held: useAccountHeld() };
}

/** Asks the account's feed for what the device does not hold yet. */
export const readFeedAgain = (): void => {
  feedEngine.catchUp();
};

/** One notification the device holds, live; null when it holds none. */
export function useHeldNotification(id: string): Notification | null {
  const row = useRow(NOTIFICATION_TABLE, id);
  return row ? toNotification(row) : null;
}

/** A notification as the device holds it now, outside React. */
export const heldNotificationNow = (id: string): Notification | null => {
  const row = heldRow(NOTIFICATION_TABLE, id);
  return row ? toNotification(row) : null;
};

/**
 * Hears of the notifications a live pull brought. A full read, at sign-in or
 * after a gap, reports none.
 */
export const onNotificationsArrived = (
  listener: (arrived: readonly Notification[]) => void,
): (() => void) =>
  onRowsArrived(rows => {
    listener(rows.map(toNotification));
  });
