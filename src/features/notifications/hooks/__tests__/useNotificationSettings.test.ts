import { act } from '@testing-library/react-native';
import {
  anAccount,
  type NotificationPreferencesSeed,
} from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { UpdateNotificationPreferencesDocument } from '#operations/user/user.generated';
import { useNotificationSettings } from '../useNotificationSettings';

jest.mock('#services/errorService');

const CHOSEN = {
  id: 'prefs-1',
  isEmailEnabled: true,
  isPushEnabled: true,
  isExpirationNotificationsEnabled: true,
  expirationDaysThreshold: 5,
  isLowStockAlertsEnabled: true,
  isQuietHoursEnabled: false,
} satisfies NotificationPreferencesSeed;

/** `CHOSEN` as the server states it. */
const CHOSEN_ON_SERVER = {
  id: 'prefs-1',
  isEmailEnabled: true,
  isPushEnabled: true,
  isExpirationNotificationsEnabled: true,
  expirationDaysThreshold: 5,
  isLowStockAlertsEnabled: true,
  isQuietHoursEnabled: false,
};

/** The server's answer to a change: the account's choices after it. */
const savedAs = (choices: Partial<typeof CHOSEN_ON_SERVER>) => {
  const notificationPreferences = {
    __typename: 'NotificationPreferences',
    ...CHOSEN_ON_SERVER,
    ...choices,
  } as const;
  return {
    updateNotificationPreferences: {
      __typename: 'UpdateNotificationPreferencesPayload',
      notificationPreferences: {
        ...notificationPreferences,
        userId: 'user-1',
        user: { __typename: 'User', id: 'user-1', notificationPreferences },
      },
    },
  } as const;
};

const openSettings = (
  server = new EdgeServer(),
  notifications: NotificationPreferencesSeed | null = CHOSEN,
) => ({
  server,
  ...renderHookOnDevice(() => useNotificationSettings(), {
    seed: [anAccount({ id: 'user-1', notifications })],
    link: server.link,
  }),
});

const sent = (server: EdgeServer) =>
  server.requestsFor(UpdateNotificationPreferencesDocument);

describe('useNotificationSettings', () => {
  it('reads the choices the account holds', () => {
    const { result } = openSettings();

    expect(result.current.hasPreferences).toBe(true);
    expect(result.current.settings).toMatchObject({
      expirationDaysThreshold: 5,
      isEmailEnabled: true,
      isPushEnabled: true,
    });
  });

  it('reads each choice an account without any holds as its default', () => {
    const { result } = openSettings(new EdgeServer(), null);

    expect(result.current.hasPreferences).toBe(false);
    expect(result.current.loading).toBe(false);
    expect(result.current.settings).toMatchObject({
      isEmailEnabled: true,
      isPushEnabled: false,
      expirationDaysThreshold: 3,
    });
  });

  it.each([
    [
      'isPushEnabled',
      false,
      { channels: { isPushEnabled: false } },
      { isPushEnabled: false },
    ],
    [
      'isLowStockAlertsEnabled',
      false,
      { features: { isLowStockAlertsEnabled: false } },
      { isLowStockAlertsEnabled: false },
    ],
    [
      'expirationDaysThreshold',
      7,
      { expiration: { expirationDaysThreshold: 7 } },
      { expirationDaysThreshold: 7 },
    ],
    [
      'isQuietHoursEnabled',
      true,
      { quietHours: { isQuietHoursEnabled: true } },
      { isQuietHoursEnabled: true },
    ],
  ] as const)(
    'sends a change to %s under its group',
    async (key, value, input, answered) => {
      const server = new EdgeServer().answers(
        UpdateNotificationPreferencesDocument,
        savedAs(answered),
      );
      const { result } = openSettings(server);

      const saved = await act(() =>
        result.current.updateNotificationSetting(key, value),
      );

      expect(sent(server)).toEqual([{ input }]);
      expect(saved).toBe(true);
    },
  );

  it('writes push and expiry alerts together in one request', async () => {
    const server = new EdgeServer().answers(
      UpdateNotificationPreferencesDocument,
      savedAs({ isPushEnabled: true, isExpirationNotificationsEnabled: true }),
    );
    const { result } = openSettings(server);

    await act(() =>
      result.current.updateMultipleSettings({
        isPushEnabled: true,
        isExpirationNotificationsEnabled: true,
      }),
    );

    expect(sent(server)).toEqual([
      {
        input: {
          channels: { isPushEnabled: true },
          expiration: { isExpirationNotificationsEnabled: true },
        },
      },
    ]);
  });

  it('shows a change before the server answers, and keeps it once it does', async () => {
    const server = new EdgeServer()
      .answers(
        UpdateNotificationPreferencesDocument,
        savedAs({ isPushEnabled: false }),
      )
      .holds(UpdateNotificationPreferencesDocument);
    const { result } = openSettings(server);

    let saving: Promise<boolean> = Promise.resolve(false);
    act(() => {
      saving = result.current.updateNotificationSetting('isPushEnabled', false);
    });
    expect(result.current.settings.isPushEnabled).toBe(false);

    await server.release();
    await act(() => saving);
    expect(result.current.settings.isPushEnabled).toBe(false);
  });

  it('reports a refused change, and puts the choice back', async () => {
    const server = new EdgeServer().answers(
      UpdateNotificationPreferencesDocument,
      {
        updateNotificationPreferences: {
          __typename: 'ForbiddenError',
          code: 'FORBIDDEN',
          message: 'Push requires a registered device',
        },
      },
    );
    const { result } = openSettings(server, {
      ...CHOSEN,
      isPushEnabled: false,
    });

    const saved = await act(() =>
      result.current.updateNotificationSetting('isPushEnabled', true),
    );

    expect(saved).toBe(false);
    expect(result.current.settings.isPushEnabled).toBe(false);
  });

  it("resets to the API's new-account defaults", async () => {
    const server = new EdgeServer().answers(
      UpdateNotificationPreferencesDocument,
      savedAs({ isPushEnabled: false }),
    );
    const { result } = openSettings(server);

    const saved = await act(() => result.current.resetToDefaults());

    expect(sent(server)).toEqual([
      {
        input: {
          channels: { isEmailEnabled: false, isPushEnabled: false },
          expiration: {
            isExpirationNotificationsEnabled: false,
            expirationNotificationFrequency: 'DAILY_MORNING',
            expirationDaysThreshold: 3,
          },
          features: {
            isLowStockAlertsEnabled: false,
            isPantryChangesEnabled: false,
            isShoppingListUpdatesEnabled: false,
            isCollaborationInvitesEnabled: true,
            isHomeInvitesEnabled: true,
            isSharedListUpdatesEnabled: false,
            isRecipeRecommendationsEnabled: false,
            isMealPlanRemindersEnabled: false,
            isCookingRemindersEnabled: false,
            isWeeklyDigestEnabled: false,
            isMonthlyReportEnabled: false,
          },
          quietHours: {
            isQuietHoursEnabled: false,
            quietHoursStart: '22:00',
            quietHoursEnd: '08:00',
          },
        },
      },
    ]);
    expect(saved).toBe(true);
  });
});
