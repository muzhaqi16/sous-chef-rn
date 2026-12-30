import type { Notification } from '#features/notifications/domain/notification';
import {
  heldNotificationPlaceNow,
  heldNotificationRecipesNow,
} from '#features/notifications/offline/notificationSource';
import { useNotificationSync } from './useNotificationSync';

/** The notification list's actions. */
export const useNotifications = () => {
  // Actions only: the list itself is `useNotificationHistory`'s, and a second
  // copy here would leave a screen holding both.
  const { syncMarkAsRead, syncDelete, syncMarkAllAsRead, syncClearRead } =
    useNotificationSync();

  return {
    handleMarkAsRead: syncMarkAsRead,
    handleMarkAllAsRead: syncMarkAllAsRead,
    handleRemoveNotification: syncDelete,
    handleClearRead: syncClearRead,
    /** The recipes a press opens, read at the press. */
    recipesNamedBy: (notification: Notification) =>
      heldNotificationRecipesNow(notification.id, null),
    /** The list or the pantry a press opens, read at the press. */
    placeNamedBy: (notification: Notification) =>
      heldNotificationPlaceNow(notification.id, null),
  };
};
