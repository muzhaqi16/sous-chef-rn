import notifee, {
  AndroidImportance,
  AndroidStyle,
  EventType,
} from 'react-native-notify-kit';
import { Platform } from 'react-native';
import { errorService } from '#services/errorService';
import { routeNotificationTap } from '#services/push/pushNotificationRouting';
import { getResolvedLanguage, onLanguageChanged, t } from '#i18n';

interface LocalNotificationParams {
  id?: string;
  title: string;
  body: string;
  // Carried through to the tray entry so a tap can be routed to the right
  // screen. FCM/Notifee payloads are flat string maps.
  data?: Record<string, string>;
}

const BIGTEXT_THRESHOLD = 50;

/**
 * Creating the channel is a synchronous native call, so it must not run per
 * notification — but the cache keys on LANGUAGE, not a boolean, because the
 * channel `name` is user-visible copy in Settings. Re-calling `createChannel`
 * with an existing id updates name and description only.
 */
let channelLanguage: string | null = null;

const ensureDefaultChannel = async (): Promise<void> => {
  if (Platform.OS !== 'android') {
    return;
  }

  const language = getResolvedLanguage();
  if (channelLanguage === language) {
    return;
  }

  await notifee.createChannel({
    id: 'default',
    name: t('labels.general'),
    importance: AndroidImportance.HIGH,
    vibration: true,
    lights: true,
  });

  channelLanguage = language;
};

export const showLocalNotification = async ({
  id,
  title,
  body,
  data,
}: LocalNotificationParams) => {
  try {
    await ensureDefaultChannel();

    await notifee.displayNotification({
      id,
      title,
      body,
      data,
      ios: {
        sound: 'default',
        categoryId: 'default',
      },
      android: {
        channelId: 'default',
        importance: AndroidImportance.HIGH,
        // An update reuses its notification's id: it replaces the entry silently.
        onlyAlertOnce: true,
        pressAction: {
          id: 'default',
          launchActivity: 'default',
        },
        style:
          body.length > BIGTEXT_THRESHOLD
            ? {
                type: AndroidStyle.BIGTEXT,
                text: body,
              }
            : undefined,
        smallIcon: 'ic_notification',
      },
    });
  } catch (error) {
    errorService.reportError(error, { operation: 'showLocalNotification' });

    // If notification fails on Android, try a basic fallback without styling
    if (Platform.OS === 'android') {
      try {
        await notifee.displayNotification({
          id: `${id}_fallback`,
          title,
          body,
          android: {
            channelId: 'default',
            importance: AndroidImportance.DEFAULT,
            smallIcon: 'ic_notification',
          },
        });
      } catch (fallbackError) {
        errorService.reportError(fallbackError, {
          operation: 'showFallbackNotification',
        });
      }
    }
  }
};

/**
 * MUST be called from index.js before `AppRegistry.registerComponent`. Routes a
 * PRESS on a notification WE drew (data-only FCM / local): foreground for a tap
 * while open, background for one that resumes or cold-launches. Also keeps the
 * Android channel name on the active language (i18n is initialized by now).
 */
export const setupNotificationHandlers = () => {
  const unsubscribeForeground = notifee.onForegroundEvent(
    ({ type, detail }) => {
      if (type === EventType.PRESS) {
        routeNotificationTap(detail.notification?.data);
      }
    },
  );

  notifee.onBackgroundEvent(async ({ type, detail }) => {
    if (type === EventType.PRESS) {
      routeNotificationTap(detail.notification?.data);
    }
  });

  // Without this the renamed channel would only reach Android settings the next
  // time a notification happened to be shown — the user switches language, opens
  // notification settings to check something, and reads the old language there.
  const unsubscribeLanguage = onLanguageChanged(() => {
    void ensureDefaultChannel();
  });

  return () => {
    unsubscribeForeground();
    unsubscribeLanguage();
  };
};
