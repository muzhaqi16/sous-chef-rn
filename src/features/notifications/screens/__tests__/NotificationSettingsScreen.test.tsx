import { Linking } from 'react-native';
import notifee from 'react-native-notify-kit';
import { CommonActions } from '@react-navigation/native';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { useStore } from '#store';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { navigationRef } from '#services/NavigationService';
import {
  anAccount,
  type NotificationPreferencesSeed,
} from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderScreenOnDevice,
  standIn,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import { osNotificationPermission } from '#/test-utils/osNotificationPermission';
import { RegisterDeviceDocument } from '#operations/auth/device.generated';
import { UpdateNotificationPreferencesDocument } from '#operations/user/user.generated';
import { notificationsTestIDs } from '#features/notifications/testIDs';
import { notificationScreens } from '../registration';

const t = translateIn('notifications');

const ME = 'user-1';

const preferencesOf = (
  overrides: NotificationPreferencesSeed = {},
): NotificationPreferencesSeed => ({
  id: 'prefs-1',
  isPushEnabled: false,
  isExpirationNotificationsEnabled: true,
  expirationNotificationFrequency: 'DAILY_MORNING',
  expirationDaysThreshold: 3,
  isQuietHoursEnabled: false,
  quietHoursStart: '22:00',
  quietHoursEnd: '08:00',
  quietHoursTimezone: null,
  ...overrides,
});

/** How the server answers a change: taking it, or refusing it. */
const ANSWERS = {
  saved: {
    updateNotificationPreferences: {
      __typename: 'UpdateNotificationPreferencesPayload',
      notificationPreferences: {
        __typename: 'NotificationPreferences',
        id: 'prefs-1',
        isPushEnabled: false,
        isExpirationNotificationsEnabled: true,
        expirationNotificationFrequency: 'DAILY_MORNING',
        expirationDaysThreshold: 3,
        isQuietHoursEnabled: false,
        quietHoursStart: '22:00',
        quietHoursEnd: '08:00',
        quietHoursTimezone: null,
      },
    },
  },
  refused: {
    updateNotificationPreferences: {
      __typename: 'ValidationError',
      code: 'VALIDATION_FAILED',
      disposition: 'FAIL',
      message: 'Refused.',
    },
  },
} as const;

interface Visit {
  preferences?: NotificationPreferencesSeed;
  /** The account's row lands only when released. */
  readHeld?: boolean;
  answer?: keyof typeof ANSWERS;
  /** Requests pass through the app's links, so the device can register. */
  realLinks?: boolean;
}

/** The screen over the user's stored preferences. */
async function openSettings({
  preferences = {},
  readHeld = false,
  answer = 'saved',
  realLinks = false,
}: Visit = {}) {
  const account = anAccount({
    id: ME,
    notifications: preferencesOf(preferences),
  });
  const server = new EdgeServer();
  if (answer === 'saved') {
    server.answers(UpdateNotificationPreferencesDocument, ANSWERS.saved);
  } else {
    server.answers(UpdateNotificationPreferencesDocument, ANSWERS.refused);
  }
  renderScreenOnDevice(
    notificationScreens.NotificationSettings,
    { name: 'NotificationSettings' },
    {
      screens: { Elsewhere: standIn },
      seed: readHeld ? [] : [account],
      link: server.link,
      realLinks,
    },
  );
  await act(async () => undefined);
  return {
    server,
    release: () => act(() => seedDevice(account)),
    sent: () => server.requestsFor(UpdateNotificationPreferencesDocument),
    answered: () => server.answered(UpdateNotificationPreferencesDocument),
  };
}

/** The screen comes back into focus, which re-reads the OS permission. */
async function focus() {
  await act(async () => {
    navigationRef.dispatch(CommonActions.navigate('Elsewhere'));
  });
  await act(async () => {
    navigationRef.goBack();
  });
}

/** Presses the blocked-push banner, named by its title, then its subtitle. */
const pressBanner = () =>
  userEvent.setup().press(
    screen.getByRole('button', {
      name: new RegExp(`^${t('notifications.disabledTitle')}`),
    }),
  );

const switchFor = (key: string) =>
  screen.getByTestId(notificationsTestIDs.settingSwitch(key));

const toggle = (key: string, value: boolean) =>
  fireEvent(switchFor(key), 'valueChange', value);

/** Presses a button of the last alert raised; a cancel has no handler. */
async function answerAlert(text: string) {
  const [, , buttons] = jest.mocked(alertService.alert).mock.lastCall ?? [];
  const button = buttons?.find(candidate => candidate.text === text);
  if (!button) throw new Error(`no "${text}" in the last alert`);
  await act(async () => {
    button.onPress?.();
  });
}

/** The open picker a row names, by its title. */
const pickerTitled = (label: string) =>
  screen.queryByRole('header', { name: label });

/** Opens the picker a row names, and presses one of its options. */
async function pick(label: string, option: string) {
  const user = userEvent.setup();
  await user.press(screen.getByRole('button', { name: label }));
  expect(pickerTitled(label)).toBeVisible();
  await user.press(screen.getByRole('button', { name: option }));
}

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({
    user: {
      id: ME,
      email: 'cook@example.com',
      isEmailVerified: true,
      isOnboarded: true,
    },
    isOnline: true,
    apiReachable: null,
  });
  osNotificationPermission({ allowed: true });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('reading the preferences', () => {
  it('shows their state, not the switches, until they are read', async () => {
    const read = await openSettings({ readHeld: true });

    expect(
      screen.getByTestId(notificationsTestIDs.settingsState),
    ).toBeVisible();
    expect(
      screen.queryByTestId(notificationsTestIDs.settingSwitch('isPushEnabled')),
    ).toBeNull();

    read.release();
    expect(switchFor('isPushEnabled')).toBeVisible();
  });

  it('shows each switch as stored', async () => {
    await openSettings({
      preferences: {
        isPushEnabled: false,
        isExpirationNotificationsEnabled: true,
      },
    });

    expect(switchFor('isExpirationNotificationsEnabled')).toBeChecked();
    expect(switchFor('isPushEnabled')).not.toBeChecked();
  });
});

describe('push', () => {
  it('asks the OS before saving push on, then registers the device', async () => {
    osNotificationPermission();
    const visit = await openSettings({ realLinks: true });

    toggle('isPushEnabled', true);
    await visit.answered();
    await visit.server.receives(RegisterDeviceDocument);

    expect(notifee.requestPermission).toHaveBeenCalledTimes(1);
    expect(visit.sent()).toEqual([
      { input: { channels: { isPushEnabled: true } } },
    ]);
    expect(visit.server.requestsFor(RegisterDeviceDocument)).toHaveLength(1);
  });

  it('offers the system settings while push is on but the OS blocks it', async () => {
    osNotificationPermission().set(false);
    jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await openSettings({ preferences: { isPushEnabled: true } });
    await focus();

    await pressBanner();
    await answerAlert(t('labels.openSettings'));

    expect(Linking.openURL).toHaveBeenCalledWith('app-settings:');
  });

  it('asks the OS from the banner where this device was never asked', async () => {
    osNotificationPermission();
    await openSettings({ preferences: { isPushEnabled: true } });

    await pressBanner();

    expect(notifee.requestPermission).toHaveBeenCalledTimes(1);
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(screen.queryByText(t('notifications.disabledTitle'))).toBeNull();
  });

  it('shows no blocked-push banner while push is off', async () => {
    osNotificationPermission().set(false);
    await openSettings({ preferences: { isPushEnabled: false } });
    await focus();

    expect(screen.queryByText(t('notifications.disabledTitle'))).toBeNull();
  });
});

describe('a setting', () => {
  it('says so when the server refuses it', async () => {
    const visit = await openSettings({ answer: 'refused' });

    toggle('isLowStockAlertsEnabled', false);
    await visit.answered();

    expect(alertService.alert).toHaveBeenCalledWith(
      t('labels.error'),
      t('notifications.updateFailed'),
    );
  });
});

describe('expiry alerts', () => {
  it('offer no frequency while they are off', async () => {
    await openSettings({
      preferences: { isExpirationNotificationsEnabled: false },
    });

    expect(
      screen.queryByText(t('notifications.notificationFrequency')),
    ).toBeNull();
  });

  it('save a picked frequency, and close the picker', async () => {
    const visit = await openSettings();

    await pick(
      t('notifications.notificationFrequency'),
      t('labels.weeklyDigest'),
    );
    await visit.answered();

    expect(visit.sent()).toEqual([
      {
        input: {
          expiration: { expirationNotificationFrequency: 'WEEKLY_DIGEST' },
        },
      },
    ]);
    expect(pickerTitled(t('notifications.notificationFrequency'))).toBeNull();
  });

  it.each([
    [
      t('notifications.notificationFrequency'),
      t('notifications.frequencyDailyMorning'),
    ],
    [
      t('notifications.alertThreshold'),
      t('notifications.thresholdNDaysBeforePlural', { n: 3 }),
    ],
  ])(
    'show "%s" as a button naming its value, which opens its choice',
    async (label, value) => {
      await openSettings();

      const row = screen.getByRole('button', { name: label });
      expect(row).toHaveAccessibilityValue({ text: value });

      await userEvent.setup().press(row);

      expect(pickerTitled(label)).toBeVisible();
    },
  );

  it('offer no threshold for a weekly digest', async () => {
    await openSettings({
      preferences: {
        expirationNotificationFrequency: 'WEEKLY_DIGEST',
      },
    });

    expect(screen.queryByText(t('notifications.alertThreshold'))).toBeNull();
  });

  it('save a picked threshold as a number of days', async () => {
    const visit = await openSettings();

    await pick(
      t('notifications.alertThreshold'),
      t('notifications.thresholdNDaysBeforePlural', { n: 7 }),
    );
    await visit.answered();

    expect(visit.sent()).toEqual([
      { input: { expiration: { expirationDaysThreshold: 7 } } },
    ]);
  });
});

describe('quiet hours', () => {
  // A window from 00:00 to 23:59 holds every minute, whatever the clock says.
  it('say so while they are on and the window holds now', async () => {
    await openSettings({
      preferences: {
        isQuietHoursEnabled: true,
        quietHoursStart: '00:00',
        quietHoursEnd: '23:59',
      },
    });

    expect(screen.getByText(t('notifications.quietHoursActive'))).toBeVisible();
  });

  it('show neither the banner nor the window while off', async () => {
    await openSettings({
      preferences: {
        isQuietHoursEnabled: false,
        quietHoursStart: '00:00',
        quietHoursEnd: '23:59',
      },
    });

    expect(screen.queryByText(t('notifications.quietHoursActive'))).toBeNull();
    expect(
      screen.queryByText(t('notifications.quietHoursSubtitle')),
    ).toBeNull();
  });
});

describe('resetting to the defaults', () => {
  const reset = async (visit: Awaited<ReturnType<typeof openSettings>>) => {
    fireEvent(
      screen.getByRole('switch', { name: t('settings.resetToDefaults') }),
      'valueChange',
      true,
    );
    await answerAlert(t('settings.resetSection'));
    await visit.answered();
  };

  it('says it is done once the server takes it', async () => {
    await reset(await openSettings());

    expect(toastService.success).toHaveBeenCalledWith(
      t('notifications.resetSuccess'),
    );
  });

  it('says so when the server refuses it', async () => {
    await reset(await openSettings({ answer: 'refused' }));

    expect(alertService.alert).toHaveBeenLastCalledWith(
      t('labels.error'),
      t('errors.resetSettingsFailed'),
    );
  });
});
