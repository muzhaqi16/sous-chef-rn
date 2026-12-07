import { useEffect, useState } from 'react';
import { useApolloClient } from '@apollo/client/react';
import { useDataState, type DataState } from '#hooks/app/useDataState';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import type { Notification } from '#features/notifications/domain/notification';
import { useHeldNotification } from '#features/notifications/offline/notificationData';
import {
  readNotification,
  type NotificationRead,
} from '#features/notifications/offline/notificationRead';

interface NotificationDetail {
  notification: Notification | null;
  /** Why there is no notification to show: still loading, offline, or none. */
  state: DataState;
  retry: () => void;
}

/**
 * The notification a detail screen shows, read from its row so a later
 * change (its read state, the stack it names) reaches the open screen. A push
 * can name one the feed has not brought yet: it is read from the server once
 * and lands as its row.
 */
export function useNotificationDetail(id: string): NotificationDetail {
  const client = useApolloClient();
  const notification = useHeldNotification(id);
  const offline = useIsApiUnavailable();
  const [read, setRead] = useState<{ id: string; found: NotificationRead }>();
  const answered = read?.id === id ? read.found : undefined;
  const asks = !notification && !offline && !answered;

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
    hasResult: !!notification || answered?.status === 'none',
    isEmpty: !notification,
  });
  return { notification, state, retry: () => setRead(undefined) };
}
