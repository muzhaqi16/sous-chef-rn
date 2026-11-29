import { useNotificationSync } from '#features/notifications/hooks/useNotificationSync';

/** The writes a notification's action buttons need. */
export function useNotificationActionData() {
  const { syncDelete } = useNotificationSync();

  /**
   * Drop a notification the user has answered — accepted or declined — from the
   * feed. Through `syncDelete`, not a bare cache write: the server still holds
   * the row, so a local-only removal returns on the next cold start.
   */
  const removeNotification = (notificationId: string) => {
    void syncDelete(notificationId);
  };

  return { removeNotification };
}
