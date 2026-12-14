import { useEffect } from 'react';
import { useOpenedFromPush } from '#features/notifications/store/notificationStore';
import { clearOpenedFromPush } from '#features/notifications/store/notificationAccessors';
import { useNotificationSync } from './useNotificationSync';

/**
 * Marks read the notification a person opened from its push, once the
 * signed-in app is there to write it, as opening it from the list does.
 */
export function useMarkPushOpenedRead() {
  const opened = useOpenedFromPush();
  const { syncMarkAsRead } = useNotificationSync();

  useEffect(() => {
    if (!opened) return;
    clearOpenedFromPush();
    void syncMarkAsRead(opened);
  }, [opened, syncMarkAsRead]);
}
