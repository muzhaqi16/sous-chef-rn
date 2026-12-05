'use no memo';

import type { MockDataFor } from '#/test-utils/apolloMockProvider';
import {
  recordMock,
  renderHookWithApollo,
  seedAccount,
} from '#/test-utils/apolloMockProvider';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import type { AccountFields } from '#entities/user/accountRows.generated';
import { UpdateNotificationPreferencesDocument } from '#operations/user/user.generated';
import { ErrorCode, ExpirationFrequency } from '#graphql/generated/schemaTypes';
import { useNotificationSettings } from '../useNotificationSettings';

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

type StoredPreferences = NonNullable<AccountFields['notificationPreferences']>;

const mockPreferencesData: StoredPreferences = {
  __typename: 'NotificationPreferences',
  id: 'pref-1',
  emailEnabled: true,
  pushEnabled: true,
  expirationNotifications: true,
  expirationNotificationFrequency: ExpirationFrequency.DailyMorning,
  expirationDaysThreshold: 5,
  lowStockAlerts: true,
  pantryChanges: true,
  shoppingListUpdates: true,
  collaborationInvites: true,
  homeInvites: true,
  sharedListUpdates: true,
  recipeRecommendations: true,
  mealPlanReminders: true,
  cookingReminders: true,
  weeklyDigest: true,
  monthlyReport: false,
  quietHoursEnabled: false,
  quietHoursStart: '22:00',
  quietHoursEnd: '08:00',
  quietHoursTimezone: 'America/New_York',
};

jest.mock('#services/errorService');

jest.mock('#hooks/apollo/useApolloErrorLogger', () => ({
  useApolloErrorLogger: jest.fn(),
}));

beforeEach(() => {
  jest.useFakeTimers();
  openReplicaForSeeds();
});

afterEach(() => {
  dropReplicaForSeeds();
  jest.useRealTimers();
});

beforeEach(() => {
  jest.clearAllMocks();
});

/** The account's row as its feed lands it, holding `prefs`; no answer is mocked. */
function withPrefs(prefs: StoredPreferences | null) {
  seedAccount({ id: 'user-1', notificationPreferences: prefs });
  return { operationMocks: [] as ReturnType<typeof recordMock>['mock'][] };
}

function updatedPrefs(
  patch: Partial<typeof mockPreferencesData>,
): MockDataFor<typeof UpdateNotificationPreferencesDocument> {
  const notificationPreferences = { ...mockPreferencesData, ...patch };
  return {
    updateNotificationPreferences: {
      __typename: 'UpdateNotificationPreferencesPayload',
      notificationPreferences: {
        ...notificationPreferences,
        userId: 'user-1',
        user: { id: 'user-1', notificationPreferences },
      },
    },
  };
}

describe('useNotificationSettings', () => {
  it('returns settings from query data', async () => {
    const { result } = renderHookWithApollo(
      () => useNotificationSettings(),
      withPrefs(mockPreferencesData),
    );

    await drainTimers();
    expect(result.current.settings.expirationDaysThreshold).toBe(5);
    expect(result.current.settings.emailEnabled).toBe(true);
    expect(result.current.settings.pushEnabled).toBe(true);
  });

  it('returns defaults when no preferences data', async () => {
    const { result } = renderHookWithApollo(
      () => useNotificationSettings(),
      withPrefs(null),
    );

    await drainTimers();
    expect(result.current.loading).toBe(false);
    expect(result.current.settings.emailEnabled).toBe(true);
    expect(result.current.settings.pushEnabled).toBe(false);
    expect(result.current.settings.expirationDaysThreshold).toBe(3);
  });

  it('returns loading state', async () => {
    const { result } = renderHookWithApollo(
      () => useNotificationSettings(),
      withPrefs(mockPreferencesData),
    );
    await drainTimers();
    expect(result.current.loading).toBe(false);
    expect(result.current.loading).toBe(false);
  });

  it('updateNotificationSetting calls mutation with nested input', async () => {
    const update = recordMock(UpdateNotificationPreferencesDocument, {
      data: updatedPrefs({ pushEnabled: true }),
    });

    const { result } = renderHookWithApollo(() => useNotificationSettings(), {
      operationMocks: [
        ...withPrefs(mockPreferencesData).operationMocks,
        update.mock,
      ],
    });

    let success: boolean = false;
    success = await drained(() =>
      result.current.updateNotificationSetting('pushEnabled', true),
    );

    expect(update.fired).toContainEqual({
      input: { channels: { pushEnabled: true } },
    });
    expect(success).toBe(true);
  });

  it('writes push and expiry alerts together in one request', async () => {
    const update = recordMock(UpdateNotificationPreferencesDocument, {
      data: updatedPrefs({ pushEnabled: true, expirationNotifications: true }),
    });

    const { result } = renderHookWithApollo(() => useNotificationSettings(), {
      operationMocks: [
        ...withPrefs(mockPreferencesData).operationMocks,
        update.mock,
      ],
    });

    await drained(() =>
      result.current.updateMultipleSettings({
        pushEnabled: true,
        expirationNotifications: true,
      }),
    );

    expect(update.fired).toEqual([
      {
        input: {
          channels: { pushEnabled: true },
          expiration: { expirationNotifications: true },
        },
      },
    ]);
  });

  it('reflects the server-confirmed value so the toggle stays put', async () => {
    const update = recordMock(UpdateNotificationPreferencesDocument, {
      data: updatedPrefs({ pushEnabled: false }),
    });

    const { result } = renderHookWithApollo(() => useNotificationSettings(), {
      operationMocks: [
        ...withPrefs(mockPreferencesData).operationMocks,
        update.mock,
      ],
    });

    await drainTimers();
    expect(result.current.settings.pushEnabled).toBe(true);

    await drained(() =>
      result.current.updateNotificationSetting('pushEnabled', false),
    );

    expect(result.current.settings.pushEnabled).toBe(false);
  });

  it('applies the change optimistically before the server responds', async () => {
    const update = recordMock(UpdateNotificationPreferencesDocument, {
      data: updatedPrefs({ pushEnabled: false }),
      held: true,
    });

    const { result } = renderHookWithApollo(() => useNotificationSettings(), {
      operationMocks: [
        ...withPrefs(mockPreferencesData).operationMocks,
        update.mock,
      ],
    });

    await drainTimers();
    expect(result.current.settings.pushEnabled).toBe(true);

    let pending: Promise<boolean> | undefined;
    await drained(async () => {
      pending = result.current.updateNotificationSetting('pushEnabled', false);
      await Promise.resolve();
    });

    // The mock has not replied yet — this value can only come from the
    // optimistic layer.
    expect(update.fired).toHaveLength(1);
    expect(result.current.settings.pushEnabled).toBe(false);

    await drained(async () => {
      update.release();
      await pending;
    });
  });

  it('reports failure when the server returns an error member', async () => {
    const update = recordMock(UpdateNotificationPreferencesDocument, {
      data: {
        updateNotificationPreferences: {
          __typename: 'ForbiddenError',
          code: ErrorCode.Forbidden,
          message: 'Push requires a registered device',
        },
      },
    });

    const { result } = renderHookWithApollo(() => useNotificationSettings(), {
      operationMocks: [
        ...withPrefs({ ...mockPreferencesData, pushEnabled: false })
          .operationMocks,
        update.mock,
      ],
    });

    await drainTimers();
    expect(result.current.settings.pushEnabled).toBe(false);

    let success: boolean = true;
    success = await drained(() =>
      result.current.updateNotificationSetting('pushEnabled', true),
    );

    expect(success).toBe(false);
    expect(result.current.settings.pushEnabled).toBe(false);
  });

  it('updateNotificationSetting maps feature keys correctly', async () => {
    const update = recordMock(UpdateNotificationPreferencesDocument, {
      data: updatedPrefs({ lowStockAlerts: false }),
    });

    const { result } = renderHookWithApollo(() => useNotificationSettings(), {
      operationMocks: [
        ...withPrefs(mockPreferencesData).operationMocks,
        update.mock,
      ],
    });

    await drained(() =>
      result.current.updateNotificationSetting('lowStockAlerts', false),
    );

    expect(update.fired).toContainEqual({
      input: { features: { lowStockAlerts: false } },
    });
  });

  it('updateNotificationSetting maps expiration keys correctly', async () => {
    const update = recordMock(UpdateNotificationPreferencesDocument, {
      data: updatedPrefs({ expirationDaysThreshold: 7 }),
    });

    const { result } = renderHookWithApollo(() => useNotificationSettings(), {
      operationMocks: [
        ...withPrefs(mockPreferencesData).operationMocks,
        update.mock,
      ],
    });

    await drained(() =>
      result.current.updateNotificationSetting('expirationDaysThreshold', 7),
    );

    expect(update.fired).toContainEqual({
      input: { expiration: { expirationDaysThreshold: 7 } },
    });
  });

  it("resetToDefaults sends the API's new-account defaults", async () => {
    const update = recordMock(UpdateNotificationPreferencesDocument, {
      data: updatedPrefs({ pushEnabled: false }),
    });

    const { result } = renderHookWithApollo(() => useNotificationSettings(), {
      operationMocks: [
        ...withPrefs(mockPreferencesData).operationMocks,
        update.mock,
      ],
    });

    let success: boolean = false;
    success = await drained(() => result.current.resetToDefaults());

    expect(update.fired).toContainEqual({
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
    });
    expect(success).toBe(true);
  });

  it('isQuietTime returns false when quiet hours disabled', async () => {
    const { result } = renderHookWithApollo(
      () => useNotificationSettings(),
      withPrefs(mockPreferencesData),
    );
    await drainTimers();
    expect(result.current.loading).toBe(false);
    expect(result.current.isQuietTime()).toBe(false);
  });

  it('isQuietTime evaluates correctly when enabled', async () => {
    const { result } = renderHookWithApollo(
      () => useNotificationSettings(),
      withPrefs({
        ...mockPreferencesData,
        quietHoursEnabled: true,
        quietHoursStart: '00:00',
        quietHoursEnd: '23:59',
      }),
    );
    await drainTimers();
    expect(result.current.settings.quietHoursEnabled).toBe(true);
    expect(result.current.isQuietTime()).toBe(true);
  });
});
