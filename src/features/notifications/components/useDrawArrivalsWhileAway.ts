import { useEffect } from 'react';
import { Platform } from 'react-native';
import { useNotificationSettings } from '#features/notifications/hooks/useNotificationSettings';
import { getNotificationCopy } from '#features/notifications/utils/notificationHelpers';
import { onNotificationsArrived } from '#features/notifications/offline/notificationData';
import { typeIsEnabled } from '#features/notifications/utils/typeIsEnabled';
import { useTranslation } from '#i18n';
import { requirePlatform } from '#platform/install';
import { showLocalNotification } from '#services/notifications/localNotificationHelper';
import { todayKey } from '#utils/dateUtils';

/**
 * Draws a notification that arrives while the app is away: with push and its
 * own toggle on, outside quiet hours. Android only: on iOS the OS already draws
 * the APNs alert for it, so a draw here would double the tray entry.
 */
export function useDrawArrivalsWhileAway(signedIn: boolean): void {
  const { settings, isQuietTime } = useNotificationSettings();
  const { t } = useTranslation('notifications');

  useEffect(() => {
    if (!signedIn || Platform.OS !== 'android') return undefined;
    return onNotificationsArrived(arrived => {
      if (requirePlatform('appLifecycle').current() === 'active') return;
      if (!settings.isPushEnabled || isQuietTime()) return;
      for (const notification of arrived) {
        if (!typeIsEnabled(notification.type, settings)) continue;
        const copy = getNotificationCopy(notification, t, todayKey());
        void showLocalNotification({
          id: notification.id,
          title: copy.title,
          body: copy.message,
          data: {
            notificationId: notification.id,
            category: notification.notificationCategory,
          },
        });
      }
    });
  }, [signedIn, settings, isQuietTime, t]);
}
