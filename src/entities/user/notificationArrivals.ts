import { inArray } from 'drizzle-orm';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import type { RowKey } from '#replica/rowWrites';
import {
  NOTIFICATION_TABLE,
  notificationRows,
  type NotificationRow,
} from './accountRows.generated';

type ArrivalListener = (arrived: readonly NotificationRow[]) => void;

const listeners = new Set<ArrivalListener>();

/**
 * Hears of the notifications a live pull brought, as the device holds them. A
 * full read, at sign-in or after a gap, reports none.
 */
export function onNotificationsArrived(listener: ArrivalListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The account feed's report of the rows a live pull added. */
export function notificationsArrived(
  store: RowStore,
  rows: readonly RowKey[],
): void {
  const ids = rows.flatMap(({ table, id }) =>
    table === NOTIFICATION_TABLE.name ? [id] : [],
  );
  if (ids.length === 0 || listeners.size === 0) return;
  const arrived = rowDb(store)
    .select()
    .from(notificationRows)
    .where(inArray(notificationRows.id, ids))
    .all();
  for (const listener of listeners) listener(arrived);
}
