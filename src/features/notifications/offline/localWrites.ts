/**
 * What each notification write changes in the account's rows. The badge is a
 * count over those rows, so it moves with them and needs no write of its own.
 */
import type { OperationVariables } from '@apollo/client';
import { eq, inArray } from 'drizzle-orm';
import {
  defineRowWrite,
  type RegisteredRowWrite,
} from '#apollo/pendingWrites/defineRowWrite';
import { inputIdOf } from '#apollo/pendingWrites/inputId';
import { deleteRow, settleGone } from '#apollo/pendingWrites/rowRemovals';
import {
  NOTIFICATION_TABLE,
  notificationRows,
  type NotificationRow,
} from '#entities/user/accountRows.generated';
import { NotificationStatus } from '#graphql/generated/schemaTypes';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import type { RowMutator, RowRead } from '#replica/rowWrites';
import { isRecord } from '#utils/isRecord';
import {
  BulkDeleteNotificationsDocument,
  MarkAllNotificationsAsReadDocument,
} from '#features/notifications/graphql/bulkNotificationMutations.generated';
import {
  DeleteNotificationDocument,
  MarkNotificationAsReadDocument,
} from '#features/notifications/graphql/notificationMutations.generated';
import { UNREAD_STATUSES } from '#features/notifications/utils/unreadStatuses';

export type MarkReadInputs = { now: string };
// The ids are taken from the held rows as the write is made.
export type MarkAllReadInputs = { now: string; ids?: readonly string[] };

const heldUnreadIds = (read: RowRead): string[] =>
  read
    .select(notificationRows, inArray(notificationRows.status, UNREAD_STATUSES))
    .map(row => row.id);

const markReadRows: RowMutator<MarkReadInputs> = {
  apply: (edit, { variables, inputs: { now } }) => {
    const id = inputIdOf(variables);
    const held = id ? edit.read(NOTIFICATION_TABLE, id) : null;
    if (!id || !held || !UNREAD_STATUSES.includes(held.status)) return;
    edit.patch(NOTIFICATION_TABLE, id, {
      status: NotificationStatus.Read,
      readAt: now,
    });
  },
};

const markAllReadRows: RowMutator<MarkAllReadInputs> = {
  captures: ['ids'],
  capture: read => ({ ids: heldUnreadIds(read) }),
  apply: (edit, { inputs: { ids = [], now } }) => {
    for (const id of ids) {
      if (!edit.read(NOTIFICATION_TABLE, id)) continue;
      edit.patch(NOTIFICATION_TABLE, id, {
        status: NotificationStatus.Read,
        readAt: now,
      });
    }
  },
  // The answer states a total and no rows: the ones it marked are written here.
  commit: (read, { inputs: { ids = [], now } }) =>
    ids
      .filter(id => read.read(NOTIFICATION_TABLE, id))
      .map(id => ({
        table: NOTIFICATION_TABLE.name,
        row: { id, status: NotificationStatus.Read, readAt: now },
      })),
};

const idsOf = ({ input }: OperationVariables): string[] => {
  const value: unknown = input;
  if (!isRecord(value) || !Array.isArray(value.ids)) return [];
  return value.ids.filter((id): id is string => typeof id === 'string');
};

const removeRows: RowMutator = {
  apply: (edit, { variables }) => {
    idsOf(variables).forEach(id => edit.remove(NOTIFICATION_TABLE, id));
  },
  removes: ({ variables }) =>
    idsOf(variables).map(id => ({ table: NOTIFICATION_TABLE.name, id })),
};

const goneRows = (_store: unknown, id: string) => [
  { table: NOTIFICATION_TABLE.name, id },
];

/** A notification the server has deleted: its held row goes too. */
export const dropGoneNotification = (id: string): void => {
  heldReplicaWrites()?.applyServer({ removed: goneRows(null, id) });
};
const settleGoneNotification = settleGone(goneRows);

/** A notification as the device holds it, or null when it holds none. */
export const heldNotification = (id: string): NotificationRow | null => {
  const store = heldReplica();
  return store
    ? rowDb(store)
        .select()
        .from(notificationRows)
        .where(eq(notificationRows.id, id))
        .get() ?? null
    : null;
};

export const markNotificationAsReadWrite = defineRowWrite(
  MarkNotificationAsReadDocument,
  { rows: markReadRows, gone: settleGoneNotification },
);
export const markAllNotificationsAsReadWrite = defineRowWrite(
  MarkAllNotificationsAsReadDocument,
  { rows: markAllReadRows },
);
export const deleteNotificationWrite = defineRowWrite(
  DeleteNotificationDocument,
  { rows: deleteRow(NOTIFICATION_TABLE), gone: settleGoneNotification },
);
export const bulkDeleteNotificationsWrite = defineRowWrite(
  BulkDeleteNotificationsDocument,
  { rows: removeRows },
);

/** The notification writes, for the kernel's list. */
export const NOTIFICATION_ROW_WRITES: readonly RegisteredRowWrite[] = [
  markNotificationAsReadWrite,
  markAllNotificationsAsReadWrite,
  deleteNotificationWrite,
  bulkDeleteNotificationsWrite,
];
