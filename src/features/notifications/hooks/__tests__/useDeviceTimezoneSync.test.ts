import { act } from '@testing-library/react-native';
import { memoryLifecycle } from '#/test-utils/memoryPlatform';
import { makeCache } from '#apollo/cache';
import type { MockDataFor } from '#/test-utils/apolloMockProvider';
import { drainTimers } from '#/test-utils/drainTimers';
import {
  recordMock,
  renderHookWithApollo,
  seedAccount,
} from '#/test-utils/apolloMockProvider';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import type { AccountFields } from '#entities/user/accountRows.generated';
import { heldAccountRow } from '#entities/user/accountRow';
import { UpdateNotificationPreferencesDocument } from '#operations/user/user.generated';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { useStore } from '#store';
import { useDeviceTimezoneSync } from '../useDeviceTimezoneSync';

jest.mock('#services/errorService');

jest.mock('#store/useAppStore', () => {
  const getState = () => ({ user: { id: 'user-1' } });
  return {
    useAppStore: jest.fn(
      (selector: (state: ReturnType<typeof getState>) => unknown) =>
        selector(getState()),
    ),
    useUser: () => (s => s.user)(getState()),
    useUserId: () => (s => s.user?.id)(getState()),
  };
});

jest.mock('#features/notifications/utils/quietHours', () => ({
  ...jest.requireActual('#features/notifications/utils/quietHours'),
  getDeviceTimezone: jest.fn(() => 'America/New_York'),
}));
const mockGetDeviceTimezone = jest.requireMock(
  '#features/notifications/utils/quietHours',
).getDeviceTimezone as jest.Mock;

type StoredPreferences = Partial<
  NonNullable<AccountFields['notificationPreferences']>
>;

const basePreferences: StoredPreferences = {
  id: 'pref-1',
  quietHoursEnabled: true,
  quietHoursTimezone: 'UTC',
};

/**
 * The account's row as its feed lands it: its preferences over the API's
 * defaults, and its settings' zone; `null` is an account with no settings yet.
 */
const holdAccount = (
  patch: StoredPreferences = {},
  timezone: string | null = 'America/New_York',
) =>
  seedAccount({
    id: 'user-1',
    notificationPreferences: {
      __typename: 'NotificationPreferences',
      ...basePreferences,
      ...patch,
    },
    settings:
      timezone === null
        ? null
        : { __typename: 'UserSettings', id: 'settings-1', timezone },
  });

const updatedPrefs = (
  patch: StoredPreferences,
): MockDataFor<typeof UpdateNotificationPreferencesDocument> => ({
  updateNotificationPreferences: {
    __typename: 'UpdateNotificationPreferencesPayload',
    notificationPreferences: { ...basePreferences, ...patch },
  },
});

/** The server's answer, stating the account's row the zone lands on. */
const settingsUpdate = (timezone: string) =>
  recordMock(UpdateUserPreferencesDocument, {
    data: {
      updateSettings: {
        __typename: 'UpdateSettingsPayload',
        userSettings: {
          id: 'settings-1',
          timezone,
          user: { id: 'user-1', settings: { id: 'settings-1', timezone } },
        },
      },
    },
  });

const SIGNED_IN = {
  id: 'user-1',
  email: 'cook@example.com',
  emailVerified: true,
  onBoarded: true,
};

const heldSettingsZone = () => heldAccountRow('user-1')?.settings?.timezone;

beforeEach(() => {
  jest.useFakeTimers();
  openReplicaForSeeds();
  // The settings write names the account the store has signed in.
  useStore.setState({ user: SIGNED_IN });
});

afterEach(() => {
  dropReplicaForSeeds();
  useStore.setState({ user: null });
  jest.useRealTimers();
});

beforeEach(() => {
  jest.clearAllMocks();
  mockGetDeviceTimezone.mockReturnValue('America/New_York');
});

/**
 * `quietHoursTimezone` is the only timezone the API reads when it defers a push
 * or schedules a reminder or digest, and it defaults to "UTC" — where a
 * 22:00–08:00 window mutes mid-afternoon in New York. `registerDevice` carries
 * a timezone too, but nothing reads it.
 */
afterEach(() => {
  jest.useRealTimers();
});

describe('useDeviceTimezoneSync', () => {
  // A morning meal-plan reminder is scheduled in this zone too, so it is kept
  // in step whether or not quiet hours are on.
  it.each<[string, StoredPreferences]>([
    ['rewrites the API default of UTC to the device zone', {}],
    [
      'keeps the zone in step while quiet hours are off',
      { quietHoursEnabled: false },
    ],
  ])('%s', async (_name, stored) => {
    const update = recordMock(UpdateNotificationPreferencesDocument, {
      data: updatedPrefs({ quietHoursTimezone: 'America/New_York' }),
    });

    holdAccount(stored);
    renderHookWithApollo(() => useDeviceTimezoneSync(), {
      operationMocks: [update.mock],
    });

    await drainTimers();
    expect(update.fired).toContainEqual({
      input: { quietHours: { quietHoursTimezone: 'America/New_York' } },
    });
  });

  it.each<[string, StoredPreferences, string | null]>([
    [
      'leaves a matching zone alone',
      { quietHoursTimezone: 'America/New_York' },
      'America/New_York',
    ],
    ['does not write when the device reports no zone', {}, null],
  ])('%s', async (_name, stored, deviceZone) => {
    mockGetDeviceTimezone.mockReturnValue(deviceZone);
    const update = recordMock(UpdateNotificationPreferencesDocument, {
      data: updatedPrefs({}),
    });

    holdAccount(stored);
    renderHookWithApollo(() => useDeviceTimezoneSync(), {
      operationMocks: [update.mock],
    });

    await drainTimers();
    expect(update.fired).toEqual([]);
  });

  /**
   * The API validates this field now, so a refusal is a real answer rather than
   * a transient miss. Latching on it would leave the account on a window the
   * server reads in the wrong zone for the life of the install.
   */
  it('writes once per zone rather than on every render', async () => {
    const update = recordMock(UpdateNotificationPreferencesDocument, {
      data: updatedPrefs({ quietHoursTimezone: 'America/New_York' }),
    });

    holdAccount();
    const { rerender } = renderHookWithApollo(() => useDeviceTimezoneSync(), {
      operationMocks: [update.mock],
    });

    await drainTimers();
    expect(update.fired).toHaveLength(1);
    rerender({});
    rerender({});
    expect(update.fired).toHaveLength(1);
  });

  /**
   * The local-first write reverts the cached field on a refusal, moving the
   * effect's dependency back to the value that triggered it — so a latch cleared
   * on failure retries forever. The retry belongs on the next launch instead.
   */
  it('does not retry a refused write within the same mount', async () => {
    const update = recordMock(UpdateNotificationPreferencesDocument, {
      data: {
        updateNotificationPreferences: {
          __typename: 'ValidationError',
          code: ErrorCode.ValidationFailed,
          message: 'Invalid timezone',
          issues: [{ path: 'quietHours.quietHoursTimezone' }],
        },
      },
    });

    holdAccount();
    renderHookWithApollo(() => useDeviceTimezoneSync(), {
      operationMocks: [update.mock],
    });

    await drainTimers();
    expect(update.fired).toHaveLength(1);
  });
});

/**
 * The settings' own zone times every scheduled send while quiet hours name
 * UTC, and defaults to "UTC" too.
 */
describe('useDeviceTimezoneSync — the settings zone', () => {
  const MATCHING = { quietHoursTimezone: 'America/New_York' };

  it('writes the device zone to settings that hold another', async () => {
    const cache = makeCache();
    const update = settingsUpdate('America/New_York');

    holdAccount(MATCHING, 'UTC');
    renderHookWithApollo(() => useDeviceTimezoneSync(), {
      cache,
      operationMocks: [update.mock],
    });

    await drainTimers();
    expect(update.fired).toEqual([
      { input: { regional: { timezone: 'America/New_York' } } },
    ]);
    expect(heldSettingsZone()).toBe('America/New_York');
  });

  // An account with no settings gets none: a row reads as a currency chosen.
  it.each<[string, string | null]>([
    [
      'leaves settings that already hold the device zone alone',
      'America/New_York',
    ],
    ['creates no settings for an account that has none', null],
  ])('%s', async (_name, held) => {
    const cache = makeCache();
    const update = settingsUpdate('America/New_York');

    holdAccount(MATCHING, held);
    renderHookWithApollo(() => useDeviceTimezoneSync(), {
      cache,
      operationMocks: [update.mock],
    });

    await drainTimers();
    expect(heldAccountRow('user-1')).toMatchObject({
      settings: held === null ? null : { timezone: held },
    });
    expect(update.fired).toEqual([]);
  });

  it('does not retry a refused settings write within the same mount', async () => {
    const cache = makeCache();
    const update = recordMock(UpdateUserPreferencesDocument, {
      data: {
        updateSettings: {
          __typename: 'ValidationError',
          code: ErrorCode.ValidationFailed,
          message: 'Invalid timezone',
          issues: [{ path: 'regional.timezone' }],
        },
      },
    });

    holdAccount(MATCHING, 'UTC');
    renderHookWithApollo(() => useDeviceTimezoneSync(), {
      cache,
      operationMocks: [update.mock],
    });

    await drainTimers();
    expect(update.fired).toHaveLength(1);
    // The refusal puts the zone the server holds back.
    expect(heldSettingsZone()).toBe('UTC');
  });

  it('follows the device to another zone when the app returns to the foreground', async () => {
    const cache = makeCache();
    const settings = settingsUpdate('Europe/Rome');
    const preferences = recordMock(UpdateNotificationPreferencesDocument, {
      data: updatedPrefs({ quietHoursTimezone: 'Europe/Rome' }),
    });

    holdAccount(MATCHING);
    renderHookWithApollo(() => useDeviceTimezoneSync(), {
      cache,
      operationMocks: [settings.mock, preferences.mock],
    });
    await drainTimers();
    expect(heldSettingsZone()).toBe('America/New_York');
    expect(settings.fired).toEqual([]);

    act(() => memoryLifecycle().moveTo('background'));
    mockGetDeviceTimezone.mockReturnValue('Europe/Rome');
    act(() => memoryLifecycle().moveTo('active'));

    await drainTimers();
    expect(settings.fired).toEqual([
      { input: { regional: { timezone: 'Europe/Rome' } } },
    ]);
    await drainTimers();
    expect(preferences.fired).toEqual([
      { input: { quietHours: { quietHoursTimezone: 'Europe/Rome' } } },
    ]);
    expect(heldSettingsZone()).toBe('Europe/Rome');
  });
});
