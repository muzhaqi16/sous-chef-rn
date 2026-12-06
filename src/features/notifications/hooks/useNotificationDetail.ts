import { useEffect, useState } from 'react';
import { useApolloClient } from '@apollo/client/react';
import { eq } from 'drizzle-orm';
import {
  NOTIFICATION_TABLE,
  notificationRows,
  type NotificationRow,
} from '#entities/user/accountRows.generated';
import { useDataState, type DataState } from '#hooks/data/useDataState';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { useRowRead } from '#replica/useLiveRows';
import {
  readNotification,
  type NotificationRead,
} from '#features/notifications/offline/notificationRead';
import {
  toDisplayNotification,
  type DisplayNotification,
} from '#features/notifications/utils/toDisplayNotification';

interface NotificationDetail {
  notification: DisplayNotification | undefined;
  /** Why there is no notification to show: still loading, offline, or none. */
  state: DataState;
  retry: () => void;
}

const readRow = (store: RowStore, id: string): NotificationRow | null =>
  rowDb(store)
    .select()
    .from(notificationRows)
    .where(eq(notificationRows.id, id))
    .get() ?? null;

/**
 * The notification a detail screen shows, read from its row so a later
 * change (its read state, the stack it names) reaches the open screen. A push
 * can name one the feed has not brought yet: it is read from the server once
 * and lands as its row.
 */
export function useNotificationDetail(id: string): NotificationDetail {
  const client = useApolloClient();
  const row = useRowRead(
    heldReplica(),
    NOTIFICATION_TABLE.name,
    id,
    readRow,
    null,
  );
  const offline = useIsApiUnavailable();
  const [read, setRead] = useState<{ id: string; found: NotificationRead }>();
  const answered = read?.id === id ? read.found : undefined;
  const asks = !row && !offline && !answered;

  useEffect(() => {
    if (!asks) return;
    let current = true;
    void readNotification(client, id).then(found => {
      if (current) setRead({ id, found });
    });
    return () => {
      current = false;
    };
  }, [asks, client, id]);

  const state = useDataState({
    loading: asks,
    error: answered?.status === 'failed' ? answered.error : undefined,
    hasResult: !!row || answered?.status === 'none',
    isEmpty: !row,
  });
  return {
    notification: row ? toDisplayNotification(row) : undefined,
    state,
    retry: () => setRead(undefined),
  };
}
