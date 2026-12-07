import { count, inArray } from 'drizzle-orm';
import {
  ACCOUNT_TABLE,
  NOTIFICATION_TABLE,
  notificationRows,
} from '#entities/user/accountRows.generated';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { heldReplica } from '#replica/heldReplica';
import { holdsKind, REACH_TABLE } from '#replica/localReplica';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';
import { UNREAD_STATUSES } from '#features/notifications/offline/unreadStatuses';

const ACCOUNT_KIND: string = SyncScopeKind.User;

/**
 * What the unread count reads. The account's row lands with every read of the
 * account in full, so a read that brings no notification still moves it.
 */
export const UNREAD_COUNT_TABLES = [
  NOTIFICATION_TABLE.name,
  ACCOUNT_TABLE.name,
  REACH_TABLE,
];

/**
 * The unread notifications the device holds: every one the server keeps, so
 * the server's own count. Null until the account's feed has read them whole.
 */
export const unreadNotificationCount = (store: RowStore): number | null =>
  holdsKind(store, ACCOUNT_KIND)
    ? rowDb(store)
        .select({ unread: count() })
        .from(notificationRows)
        .where(inArray(notificationRows.status, UNREAD_STATUSES))
        .get()?.unread ?? 0
    : null;

/** The unread count now, outside React; null until it is held. */
export const unreadCountNow = (): number | null => {
  const store = heldReplica();
  return store ? unreadNotificationCount(store) : null;
};

/** The unread badge; 0, drawing nothing, until the notifications are held. */
export function useUnreadNotificationCount(): number {
  return (
    useTableRead(
      heldReplica(),
      UNREAD_COUNT_TABLES,
      'unread-count',
      unreadNotificationCount,
      null,
    ) ?? 0
  );
}
