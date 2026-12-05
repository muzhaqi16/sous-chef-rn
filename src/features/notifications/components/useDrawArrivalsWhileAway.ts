import { useEffect } from 'react';
import { Platform } from 'react-native';
import { onNotificationsArrived } from '#entities/user/notificationArrivals';
import { useNotificationSettings } from '#features/notifications/hooks/useNotificationSettings';
import { getNotificationCopy } from '#features/notifications/utils/notificationHelpers';
import { toDisplayNotification } from '#features/notifications/utils/toDisplayNotification';
import { typeIsEnabled } from '#features/notifications/utils/typeIsEnabled';
import { useTranslation } from '#i18n';
import { requirePlatform } from '#platform/install';
import { showLocalNotification } from '#services/notifications/localNotificationHelper';
import { todayKey } from '#utils/dateUtils';

/**
 * Draws a notification that arrives while the app is away, outside quiet hours
 * and where its toggle is on. Android only: on iOS the OS already draws the
 * APNs alert for it, so a draw here would double the tray entry.
 */
export function useDrawArrivalsWhileAway(signedIn: boolean): void {
  const { settings, isQuietTime } = useNotificationSettings();
  const { t } = useTranslation();

  useEffect(() => {
    if (!signedIn || Platform.OS !== 'android') return undefined;
    return onNotificationsArrived(arrived => {
      if (requirePlatform('appLifecycle').current() === 'active') return;
      if (isQuietTime()) return;
      for (const row of arrived) {
        if (!typeIsEnabled(row.type, settings)) continue;
        const copy = getNotificationCopy(
          toDisplayNotification(row),
          t,
          todayKey(),
        );
        const data: Record<string, string> = { notificationId: row.id };
        if (row.category) data.category = row.category;
        void showLocalNotification({
          id: row.id,
          title: copy.title,
          body: copy.message,
          data,
        });
      }
    });
  }, [signedIn, settings, isQuietTime, t]);
}
