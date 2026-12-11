import type { ApolloClient } from '@apollo/client';
import { rawQuery } from '#apollo/feed/rowFeedParts';
import { NOTIFICATION_TABLE } from '#entities/account/accountRows.generated';
import { heldReplicaWrites } from '#replica/heldReplica';
import { isRecord } from '#utils/isRecord';
import { NotificationDetailDocument } from '#features/notifications/hooks/useNotificationDetail.generated';

/** What reading one notification from the server found. */
export type NotificationRead =
  | { status: 'landed' }
  | { status: 'none' }
  | { status: 'failed'; error: unknown };

/** Reads one notification from the server and lands it as its row. */
export async function readNotification(
  client: ApolloClient,
  id: string,
): Promise<NotificationRead> {
  const { data, error } = await rawQuery(client, NotificationDetailDocument, {
    id,
  });
  if (!data) return { status: 'failed', error };
  const row = data.notification;
  if (!isRecord(row) || typeof row.id !== 'string') return { status: 'none' };
  heldReplicaWrites()?.applyServer({
    rows: [{ table: NOTIFICATION_TABLE.name, row: { ...row, id: row.id } }],
  });
  return { status: 'landed' };
}
