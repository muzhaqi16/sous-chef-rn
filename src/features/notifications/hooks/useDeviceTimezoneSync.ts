import { useEffect, useRef, useState, type RefObject } from 'react';
import { requirePlatform } from '#platform/install';
import { useApolloClient, useMutation } from '@apollo/client/react';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import { useAccount } from '#entities/user/accountData';
import { applyAccountSettings } from '#hooks/settings/useUpdateSettings';
import { getDeviceTimezone } from '#features/notifications/utils/quietHours';
import { logger } from '#utils/environment';
import { t } from '#i18n';
import {
  useAccountNotificationSettings,
  useSaveNotificationSettings,
} from '#features/notifications/offline/notificationSettingsData';

/**
 * Writes the device's zone over `held` once per mount and zone: a refusal
 * reverts the field, which re-arms the effect, so retrying within the mount
 * loops. The next launch retries it.
 */
function writeZoneOnce(
  attemptedFor: RefObject<string | null>,
  deviceTimezone: string,
  held: string | null | undefined,
  refusal: string,
  write: () => Promise<boolean>,
): void {
  if (held === deviceTimezone || attemptedFor.current === deviceTimezone) {
    return;
  }
  attemptedFor.current = deviceTimezone;
  void write().then(persisted => {
    if (!persisted) logger.warn(refusal, { deviceTimezone });
  });
}

/**
 * Points both account zones ("UTC" until written) at the device's, app-wide so a
 * traveller re-syncs. The API times every send in `quietHoursTimezone`, quiet
 * hours on or off, or `timezone` while that is UTC; `registerDevice`'s times none.
 */
export const useDeviceTimezoneSync = (): void => {
  const client = useApolloClient();
  const { account } = useAccount();
  const { settings: notificationSettings, held: preferencesHeld } =
    useAccountNotificationSettings();
  const saveSettings = useSaveNotificationSettings();
  const [updateSettings] = useMutation(UpdateUserPreferencesDocument, {
    context: { localFirst: true },
  });

  const { quietHoursTimezone } = notificationSettings;
  const settings = account?.settings;
  const settingsId = settings?.id;
  const settingsTimezone = settings?.timezone;

  const attemptedFor = useRef<string | null>(null);
  const settingsAttemptedFor = useRef<string | null>(null);

  // Re-sampled on foreground: read once at mount, it answers for every session
  // except the one the zone changes in — the one this hook exists for.
  const [deviceTimezone, setDeviceTimezone] = useState(getDeviceTimezone);

  useEffect(
    () =>
      requirePlatform('appLifecycle').subscribe(status => {
        if (status === 'active') setDeviceTimezone(getDeviceTimezone());
      }),
    [],
  );

  useEffect(() => {
    if (!deviceTimezone || !preferencesHeld) return;
    writeZoneOnce(
      attemptedFor,
      deviceTimezone,
      quietHoursTimezone,
      'Quiet-hours timezone sync refused',
      () => saveSettings({ quietHoursTimezone: deviceTimezone }),
    );
  }, [deviceTimezone, preferencesHeld, quietHoursTimezone, saveSettings]);

  useEffect(() => {
    // No settings on the account yet: the first settings write makes them, and
    // the region-currency default reads none as a currency never chosen.
    if (!deviceTimezone || !settingsId) return;
    writeZoneOnce(
      settingsAttemptedFor,
      deviceTimezone,
      settingsTimezone,
      'Settings timezone sync refused',
      () =>
        applyAccountSettings({
          cache: client.cache,
          updates: { timezone: deviceTimezone },
          mutate: updateSettings,
          settle: { fallback: t('settings.updateFailed'), present: 'none' },
        }),
    );
  }, [client, deviceTimezone, settingsId, settingsTimezone, updateSettings]);
};
