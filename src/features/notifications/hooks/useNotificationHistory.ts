/**
 * The notification feed, read from the account's rows. The device holds every
 * notification the server keeps, so a category narrows what it holds and there
 * is no page left to ask for.
 */

import { useDataState, type DataState } from '#hooks/app/useDataState';
import { useIsApiUnavailable } from '#store/useAppStore';
import {
  heldReadLoading,
  readFeedAgain,
  useFeedStalled,
} from '#hooks/data/feedState';
import type { Notification } from '#features/notifications/domain/notification';
import type { NotificationCategory } from '#features/notifications/domain/notificationCategory';
import { useNotificationFeed } from '#features/notifications/offline/notificationData';
import type { RefreshOutcome } from '#utils/refreshOutcome';

interface NotificationHistory {
  notifications: readonly Notification[];
  /** Why there is no feed to show: not held yet, offline, or none. */
  state: DataState;
  /** Reads the account's feed again. */
  retry: () => Promise<RefreshOutcome>;
}

export function useNotificationHistory(
  category: NotificationCategory | null,
): NotificationHistory {
  const { notifications, held } = useNotificationFeed(category);
  const offline = useIsApiUnavailable();
  const stalled = useFeedStalled();
  const state = useDataState({
    loading: heldReadLoading({ held, offline, stalled }),
    hasResult: held,
    isEmpty: notifications.length === 0,
  });
  return { notifications, state, retry: readFeedAgain };
}
