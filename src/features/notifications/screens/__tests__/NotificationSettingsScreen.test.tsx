import React from 'react';
import { Linking } from 'react-native';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { t } from '#i18n';
import { useStore } from '#store';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { PermissionService } from '#services/permissions/PermissionService';
import { registerDeviceInBackground } from '#services/device/deviceRegistration';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { ModalPicker } from '#components/molecules/ModalPicker';
import {
  anAccount,
  type NotificationPreferencesSeed,
} from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import { UpdateNotificationPreferencesDocument } from '#operations/user/user.generated';
import { notificationsTestIDs } from '#features/notifications/testIDs';
import { NotificationSettingsScreen } from '../NotificationSettingsScreen';

jest.mock('#hooks/navigation/useAppNavigation');
// Registration carries the device's push token, read from the OS.
jest.mock('#services/device/deviceRegistration');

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
}

/** The screen over the user's stored preferences. */
async function openSettings({
  preferences = {},
  readHeld = false,
  answer = 'saved',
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
  renderOnDevice(<NotificationSettingsScreen />, {
    seed: readHeld ? [] : [account],
    link: server.link,
  });
  await act(async () => undefined);
  return {
    server,
    release: () => act(() => seedDevice(account)),
    sent: () => server.requestsFor(UpdateNotificationPreferencesDocument),
    answered: () => server.answered(UpdateNotificationPreferencesDocument),
  };
}

/** The screen comes into focus, which re-reads the OS permission. */
async function focus() {
  const [rendered] = jest.mocked(useAppNavigation).mock.results;
  if (rendered?.type !== 'return')
    throw new Error('the screen read no navigation');
  const { addListener } = rendered.value.navigation;
  await act(async () => {
    for (const [event, listener] of jest.mocked(addListener).mock.calls) {
      if (event === 'focus') listener({ type: 'focus' });
    }
  });
}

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

const pickerLabelled = (label: string) =>
  screen
    .UNSAFE_getAllByType(ModalPicker)
    .find(picker => picker.props.label === label);

/** Opens the picker a row names, and presses one of its options. */
function pick(label: string, option: string) {
  fireEvent.press(screen.getByText(label));
  const picker = pickerLabelled(label);
  if (!picker) throw new Error(`no picker labelled "${label}"`);
  fireEvent.press(within(picker).getByText(option));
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
  jest.spyOn(PermissionService, 'check').mockResolvedValue('granted');
  jest.spyOn(PermissionService, 'request').mockResolvedValue('granted');
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('reading the preferences', () => {
  it('shows their state, not the switches, until they are read', async () => {
    const read = await openSettings({ readHeld: true });

    expect(screen.getByTestId(notificationsTestIDs.settingsState)).toBeTruthy();
    expect(
      screen.queryByTestId(notificationsTestIDs.settingSwitch('isPushEnabled')),
    ).toBeNull();

    read.release();
    expect(switchFor('isPushEnabled')).toBeTruthy();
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
    const visit = await openSettings();

    toggle('isPushEnabled', true);
    await visit.answered();

    expect(PermissionService.request).toHaveBeenCalledWith('notifications');
    expect(visit.sent()).toEqual([
      { input: { channels: { isPushEnabled: true } } },
    ]);
    expect(registerDeviceInBackground).toHaveBeenCalled();
  });

  it('offers the system settings while push is on but the OS blocks it', async () => {
    jest.mocked(PermissionService.check).mockResolvedValue('denied');
    jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await openSettings({ preferences: { isPushEnabled: true } });
    await focus();

    fireEvent.press(screen.getByText(t('notifications.disabledTitle')));
    await answerAlert(t('labels.openSettings'));

    expect(Linking.openURL).toHaveBeenCalledWith('app-settings:');
  });

  it('shows no blocked-push banner while push is off', async () => {
    jest.mocked(PermissionService.check).mockResolvedValue('denied');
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

    pick(t('notifications.notificationFrequency'), t('labels.weeklyDigest'));
    await visit.answered();

    expect(visit.sent()).toEqual([
      {
        input: {
          expiration: { expirationNotificationFrequency: 'WEEKLY_DIGEST' },
        },
      },
    ]);
    expect(
      pickerLabelled(t('notifications.notificationFrequency'))?.props.visible,
    ).toBe(false);
  });

  // Each opens a choice: a button naming its value, ending in a chevron.
  it('show their pickers as buttons that open a choice', async () => {
    await openSettings();

    const rows: [label: string, value: string][] = [
      [
        t('notifications.notificationFrequency'),
        t('notifications.frequencyDailyMorning'),
      ],
      [
        t('notifications.alertThreshold'),
        t('notifications.thresholdNDaysBeforePlural', { n: 3 }),
      ],
    ];
    for (const [label, value] of rows) {
      const row = screen.getByRole('button', { name: label });
      expect(row).toHaveAccessibilityValue({ text: value });
      expect(
        within(row).UNSAFE_queryAllByProps({ name: 'chevron-forward' }),
      ).not.toHaveLength(0);
    }
  });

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

    pick(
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

    expect(screen.getByText(t('notifications.quietHoursActive'))).toBeTruthy();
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
