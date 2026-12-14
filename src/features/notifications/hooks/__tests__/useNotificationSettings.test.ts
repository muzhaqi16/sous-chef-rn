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
  emailEnabled: true,
  pushEnabled: true,
  expirationNotifications: true,
  expirationDaysThreshold: 5,
  lowStockAlerts: true,
  quietHoursEnabled: false,
} satisfies NotificationPreferencesSeed;

/** The server's answer to a change: the account's choices after it. */
const savedAs = (choices: NotificationPreferencesSeed) => {
  const notificationPreferences = {
    __typename: 'NotificationPreferences',
    ...CHOSEN,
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
      emailEnabled: true,
      pushEnabled: true,
    });
  });

  it('reads each choice an account without any holds as its default', () => {
    const { result } = openSettings(new EdgeServer(), null);

    expect(result.current.hasPreferences).toBe(false);
    expect(result.current.loading).toBe(false);
    expect(result.current.settings).toMatchObject({
      emailEnabled: true,
      pushEnabled: false,
      expirationDaysThreshold: 3,
    });
  });

  it.each([
    ['pushEnabled', false, { channels: { pushEnabled: false } }],
    ['lowStockAlerts', false, { features: { lowStockAlerts: false } }],
    [
      'expirationDaysThreshold',
      7,
      { expiration: { expirationDaysThreshold: 7 } },
    ],
    ['quietHoursEnabled', true, { quietHours: { quietHoursEnabled: true } }],
  ] as const)(
    'sends a change to %s under its group',
    async (key, value, input) => {
      const server = new EdgeServer().answers(
        UpdateNotificationPreferencesDocument,
        savedAs({ [key]: value }),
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
      savedAs({ pushEnabled: true, expirationNotifications: true }),
    );
    const { result } = openSettings(server);

    await act(() =>
      result.current.updateMultipleSettings({
        pushEnabled: true,
        expirationNotifications: true,
      }),
    );

    expect(sent(server)).toEqual([
      {
        input: {
          channels: { pushEnabled: true },
          expiration: { expirationNotifications: true },
        },
      },
    ]);
  });

  it('shows a change before the server answers, and keeps it once it does', async () => {
    const server = new EdgeServer()
      .answers(
        UpdateNotificationPreferencesDocument,
        savedAs({ pushEnabled: false }),
      )
      .holds(UpdateNotificationPreferencesDocument);
    const { result } = openSettings(server);

    let saving: Promise<boolean> = Promise.resolve(false);
    act(() => {
      saving = result.current.updateNotificationSetting('pushEnabled', false);
    });
    expect(result.current.settings.pushEnabled).toBe(false);

    await server.release();
    await act(() => saving);
    expect(result.current.settings.pushEnabled).toBe(false);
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
    const { result } = openSettings(server, { ...CHOSEN, pushEnabled: false });

    const saved = await act(() =>
      result.current.updateNotificationSetting('pushEnabled', true),
    );

    expect(saved).toBe(false);
    expect(result.current.settings.pushEnabled).toBe(false);
  });

  it("resets to the API's new-account defaults", async () => {
    const server = new EdgeServer().answers(
      UpdateNotificationPreferencesDocument,
      savedAs({ pushEnabled: false }),
    );
    const { result } = openSettings(server);

    const saved = await act(() => result.current.resetToDefaults());

    expect(sent(server)).toEqual([
      {
        input: {
          channels: { emailEnabled: false, pushEnabled: false },
          expiration: {
            expirationNotifications: false,
            expirationNotificationFrequency: 'DAILY_MORNING',
            expirationDaysThreshold: 3,
          },
          features: {
            lowStockAlerts: false,
            pantryChanges: false,
            shoppingListUpdates: false,
            collaborationInvites: true,
            homeInvites: true,
            sharedListUpdates: false,
            recipeRecommendations: false,
            mealPlanReminders: false,
            cookingReminders: false,
            weeklyDigest: false,
            monthlyReport: false,
          },
          quietHours: {
            quietHoursEnabled: false,
            quietHoursStart: '22:00',
            quietHoursEnd: '08:00',
          },
        },
      },
    ]);
    expect(saved).toBe(true);
  });
});
