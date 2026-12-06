import { useNotificationSync } from './useNotificationSync';

/** The notification list's actions. */
export const useNotifications = () => {
  // Actions only. The feed comes from `useNotificationHistory`, which reads the
  // Apollo cache; a second copy here would leave a screen holding both with no
  // rule for which is current.
  const { syncMarkAsRead, syncDelete, syncMarkAllAsRead, syncClearRead } =
    useNotificationSync();

  return {
    handleMarkAsRead: syncMarkAsRead,
    handleMarkAllAsRead: syncMarkAllAsRead,
    handleRemoveNotification: syncDelete,
    handleClearRead: syncClearRead,
  };
};
