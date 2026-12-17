import notifee, {
  AuthorizationStatus,
  type NotificationSettings,
} from 'react-native-notify-kit';

// What Notifee's jest mock answers, read before a test replaces it.
const shippedSettings = jest
  .mocked(notifee.getNotificationSettings)
  .getMockImplementation();

/** The device's notification permission, as a test moves it. */
export interface OsNotificationPermission {
  /** The person allows or blocks notifications in the system settings. */
  set(allowed: boolean): void;
}

/**
 * The device's notification permission at its edge, Notifee (iOS, Jest's
 * platform): `allowed` is what the device holds, not yet decided unless said;
 * `promptAllows` is how the person answers the OS prompt, which the device
 * then holds.
 */
export function osNotificationPermission({
  allowed = false,
  promptAllows = true,
}: {
  allowed?: boolean;
  promptAllows?: boolean;
} = {}): OsNotificationPermission {
  let status = allowed
    ? AuthorizationStatus.AUTHORIZED
    : AuthorizationStatus.NOT_DETERMINED;
  const settings = async (): Promise<NotificationSettings> => {
    if (!shippedSettings) {
      throw new Error("Notifee's jest mock answers no notification settings");
    }
    return { ...(await shippedSettings()), authorizationStatus: status };
  };
  jest.mocked(notifee.getNotificationSettings).mockImplementation(settings);
  jest.mocked(notifee.requestPermission).mockImplementation(async () => {
    status = promptAllows
      ? AuthorizationStatus.AUTHORIZED
      : AuthorizationStatus.DENIED;
    return settings();
  });
  return {
    set(next) {
      status = next
        ? AuthorizationStatus.AUTHORIZED
        : AuthorizationStatus.DENIED;
    },
  };
}
