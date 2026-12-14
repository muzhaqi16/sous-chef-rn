import { act } from '@testing-library/react-native';
import {
  anAccount,
  type NotificationPreferencesSeed,
} from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { memoryLifecycle } from '#/test-utils/memoryPlatform';
import { useAccount } from '#entities/account/accountData';
import { UpdateNotificationPreferencesDocument } from '#operations/user/user.generated';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import { useDeviceTimezoneSync } from '../useDeviceTimezoneSync';

jest.mock('#services/errorService');

// The account's settings hold New York unless a test says otherwise.
const NEW_YORK = 'America/New_York';
const ROME = 'Europe/Rome';

// Read before any test spies on it, so a second spy never calls the first.
const resolved = Intl.DateTimeFormat.prototype.resolvedOptions;

/** The zone the device reports; '' is a device that reports none. */
function deviceIn(timeZone: string) {
  jest
    .spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
    .mockImplementation(function (this: Intl.DateTimeFormat) {
      return { ...resolved.call(this), timeZone };
    });
}

const refused = (path: string) =>
  ({
    __typename: 'ValidationError',
    code: 'VALIDATION_FAILED',
    message: `Invalid timezone at ${path}`,
  } as const);

const preferencesSaved = (quietHoursTimezone: string) =>
  ({
    updateNotificationPreferences: {
      __typename: 'UpdateNotificationPreferencesPayload',
      notificationPreferences: {
        __typename: 'NotificationPreferences',
        id: 'prefs-1',
        isQuietHoursEnabled: true,
        quietHoursTimezone,
      },
    },
  } as const);

const settingsSaved = (timezone: string) =>
  ({
    updateSettings: {
      __typename: 'UpdateSettingsPayload',
      userSettings: {
        __typename: 'UserSettings',
        id: 'settings-1',
        timezone,
        user: {
          __typename: 'User',
          id: 'user-1',
          settings: { __typename: 'UserSettings', id: 'settings-1', timezone },
        },
      },
    },
  } as const);

interface Syncing {
  notifications?: NotificationPreferencesSeed;
  /** False is an account with no settings yet. */
  hasSettings?: boolean;
  server?: EdgeServer;
}

/** The sync over the account's choices, and the zone its settings hold. */
function syncing({
  notifications = {},
  hasSettings = true,
  server = new EdgeServer(),
}: Syncing = {}) {
  const view = renderHookOnDevice(
    () => {
      useDeviceTimezoneSync();
      return useAccount().account?.settings?.timezone;
    },
    {
      seed: [
        anAccount({
          id: 'user-1',
          settings: hasSettings ? {} : null,
          notifications: {
            id: 'prefs-1',
            isQuietHoursEnabled: true,
            quietHoursTimezone: 'UTC',
            ...notifications,
          },
        }),
      ],
      link: server.link,
    },
  );
  return {
    ...view,
    preferencesSent: () =>
      server.requestsFor(UpdateNotificationPreferencesDocument),
    settingsSent: () => server.requestsFor(UpdateUserPreferencesDocument),
  };
}

/** Lets what the mount started reach the server. */
const settle = () => act(async () => undefined);

beforeEach(() => {
  deviceIn(NEW_YORK);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('the quiet-hours zone', () => {
  // A morning meal-plan reminder is scheduled in this zone too, so it is kept
  // in step whether or not quiet hours are on.
  it.each([
    ['rewrites the API default of UTC to the device zone', true],
    ['keeps the zone in step while quiet hours are off', false],
  ])('%s', async (_name, isQuietHoursEnabled) => {
    const server = new EdgeServer().answers(
      UpdateNotificationPreferencesDocument,
      preferencesSaved(NEW_YORK),
    );
    const sync = syncing({
      notifications: { isQuietHoursEnabled: isQuietHoursEnabled },
      server,
    });

    await server.answered(UpdateNotificationPreferencesDocument);

    expect(sync.preferencesSent()).toEqual([
      { input: { quietHours: { quietHoursTimezone: NEW_YORK } } },
    ]);
  });

  it.each([
    ['leaves a matching zone alone', NEW_YORK, NEW_YORK],
    ['does not write when the device reports no zone', '', 'UTC'],
  ])('%s', async (_name, device, held) => {
    deviceIn(device);
    const sync = syncing({ notifications: { quietHoursTimezone: held } });

    await settle();

    expect(sync.preferencesSent()).toEqual([]);
  });

  it('writes once per zone rather than on every render', async () => {
    const server = new EdgeServer().answers(
      UpdateNotificationPreferencesDocument,
      preferencesSaved(NEW_YORK),
    );
    const sync = syncing({ server });
    await server.answered(UpdateNotificationPreferencesDocument);

    sync.rerender({});
    sync.rerender({});
    await settle();

    expect(sync.preferencesSent()).toHaveLength(1);
  });

  // A refusal puts the zone back, which would re-arm the write: the next
  // launch retries it instead.
  it('does not retry a refused write within the same mount', async () => {
    const server = new EdgeServer().answers(
      UpdateNotificationPreferencesDocument,
      {
        updateNotificationPreferences: refused('quietHours.quietHoursTimezone'),
      },
    );
    const sync = syncing({ server });

    await server.answered(UpdateNotificationPreferencesDocument);
    await settle();

    expect(sync.preferencesSent()).toHaveLength(1);
  });
});

// The settings' own zone times every scheduled send while quiet hours name UTC.
describe('the settings zone', () => {
  const MATCHING = { quietHoursTimezone: ROME };

  it('writes the device zone to settings that hold another', async () => {
    deviceIn(ROME);
    const server = new EdgeServer().answers(
      UpdateUserPreferencesDocument,
      settingsSaved(ROME),
    );
    const sync = syncing({ notifications: MATCHING, server });

    await server.answered(UpdateUserPreferencesDocument);

    expect(sync.settingsSent()).toEqual([
      { input: { regional: { timezone: ROME } } },
    ]);
    expect(sync.result.current).toBe(ROME);
  });

  // An account with no settings gets none: a row reads as a currency chosen.
  it.each([
    ['leaves settings that already hold the device zone alone', NEW_YORK, true],
    ['creates no settings for an account that has none', ROME, false],
  ])('%s', async (_name, device, hasSettings) => {
    deviceIn(device);
    const sync = syncing({
      notifications: { quietHoursTimezone: device },
      hasSettings,
    });

    await settle();

    expect(sync.settingsSent()).toEqual([]);
    expect(sync.result.current).toBe(hasSettings ? NEW_YORK : undefined);
  });

  it('does not retry a refused settings write, and keeps the zone held', async () => {
    deviceIn(ROME);
    const server = new EdgeServer().answers(UpdateUserPreferencesDocument, {
      updateSettings: refused('regional.timezone'),
    });
    const sync = syncing({ notifications: MATCHING, server });

    await server.answered(UpdateUserPreferencesDocument);
    await settle();

    expect(sync.settingsSent()).toHaveLength(1);
    expect(sync.result.current).toBe(NEW_YORK);
  });

  it('follows the device to another zone when the app returns to the foreground', async () => {
    const server = new EdgeServer()
      .answers(UpdateUserPreferencesDocument, settingsSaved(ROME))
      .answers(UpdateNotificationPreferencesDocument, preferencesSaved(ROME));
    const sync = syncing({
      notifications: { quietHoursTimezone: NEW_YORK },
      server,
    });
    await settle();
    expect(sync.settingsSent()).toEqual([]);

    act(() => memoryLifecycle().moveTo('background'));
    deviceIn(ROME);
    act(() => memoryLifecycle().moveTo('active'));
    await server.answered(UpdateUserPreferencesDocument);
    await server.answered(UpdateNotificationPreferencesDocument);

    expect(sync.settingsSent()).toEqual([
      { input: { regional: { timezone: ROME } } },
    ]);
    expect(sync.preferencesSent()).toEqual([
      { input: { quietHours: { quietHoursTimezone: ROME } } },
    ]);
    expect(sync.result.current).toBe(ROME);
  });
});
