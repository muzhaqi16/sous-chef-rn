/**
 * The notification feed, read from the account's rows. The device holds every
 * notification the server keeps, so a category narrows what it holds and there
 * is no page left to ask for.
 */

import { desc, eq } from 'drizzle-orm';
import { feedEngine } from '#apollo/feed/feedEngine';
import { useAccountHeld } from '#entities/user/accountRow';
import {
  NOTIFICATION_TABLE,
  notificationRows,
  type NotificationRow,
} from '#entities/user/accountRows.generated';
import type { NotificationCategory } from '#graphql/generated/schemaTypes';
import { useDataState, type DataState } from '#hooks/data/useDataState';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';
import {
  toDisplayNotification,
  type DisplayNotification,
} from '#features/notifications/utils/toDisplayNotification';

const NO_ROWS: NotificationRow[] = [];

const readFeed = (
  store: RowStore,
  category: NotificationCategory | null,
): NotificationRow[] =>
  rowDb(store)
    .select()
    .from(notificationRows)
    .where(category ? eq(notificationRows.category, category) : undefined)
    .orderBy(desc(notificationRows.sentAt))
    .all();

interface NotificationHistory {
  notifications: DisplayNotification[];
  /** Why there is no feed to show: not held yet, offline, or none. */
  state: DataState;
  /** Reads the account's feed again. */
  retry: () => void;
}

export function useNotificationHistory(
  category: NotificationCategory | null,
): NotificationHistory {
  const rows = useTableRead(
    heldReplica(),
    NOTIFICATION_TABLE.name,
    `feed:${category ?? 'all'}`,
    store => readFeed(store, category),
    NO_ROWS,
  );
  const held = useAccountHeld();
  const offline = useIsApiUnavailable();
  const state = useDataState({
    loading: !held && !offline,
    hasResult: held,
    isEmpty: rows.length === 0,
  });
  return {
    notifications: rows.map(toDisplayNotification),
    state,
    retry: () => {
      feedEngine.catchUp();
    },
  };
}
