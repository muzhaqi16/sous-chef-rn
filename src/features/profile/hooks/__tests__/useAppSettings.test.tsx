import { makeCache } from '#apollo/cache';
import {
  recordMock,
  renderHookWithApollo,
  seedAccount,
  type MockDataFor,
} from '#/test-utils/apolloMockProvider';
import { drained } from '#/test-utils/drainTimers';
import { mockAppStore } from '#/test-utils/mockAppStore';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import { UnitSystem } from '#graphql/generated/schemaTypes';
import { useAppSettings } from '../useAppSettings';

jest.mock('#store/useAppStore', () =>
  mockAppStore({ user: { id: 'user-1' } as never }),
);

/** The account as the device holds it; `null` settings, an account with none yet. */
const holdAccount = (
  settings: { preferredUnitSystem: UnitSystem } | null = {
    preferredUnitSystem: UnitSystem.Metric,
  },
) =>
  seedAccount({
    id: 'user-1',
    settings: settings && {
      __typename: 'UserSettings',
      id: 'settings-1',
      ...settings,
    },
  });

/** The server's answer, the account in the unit system it now holds. */
const applied = (unitSystem = UnitSystem.Imperial) => {
  const data: MockDataFor<typeof UpdateUserPreferencesDocument> = {
    updateSettings: {
      __typename: 'UpdateSettingsPayload',
      userSettings: {
        __typename: 'UserSettings',
        id: 'settings-1',
        preferredUnitSystem: unitSystem,
        user: {
          __typename: 'User',
          id: 'user-1',
          settings: {
            __typename: 'UserSettings',
            id: 'settings-1',
            preferredUnitSystem: unitSystem,
          },
        },
      },
    },
  };
  return recordMock(UpdateUserPreferencesDocument, { data });
};

const renderSettings = (
  cache: ReturnType<typeof makeCache>,
  mocks: ReturnType<typeof recordMock>[],
) =>
  renderHookWithApollo(() => useAppSettings(), {
    cache,
    operationMocks: mocks.map(mock => mock.mock),
  });

beforeEach(() => {
  jest.useFakeTimers();
  openReplicaForSeeds();
});

afterEach(() => {
  dropReplicaForSeeds();
  jest.useRealTimers();
});

describe('useAppSettings', () => {
  it('reads Device default for an account with no settings row, as the server does', () => {
    holdAccount(null);
    const { result } = renderSettings(makeCache(), []);

    expect(result.current.loading).toBe(false);
    expect(result.current.settings.preferredUnitSystem).toBe(UnitSystem.System);
  });

  it('resets the unit system to Device default', async () => {
    const reset = applied();
    holdAccount();
    const { result } = renderSettings(makeCache(), [reset]);
    expect(result.current.hasLoadedSettings).toBe(true);

    await drained(() => result.current.resetToDefaults());

    expect(reset.fired[0]).toMatchObject({
      input: { regional: { preferredUnitSystem: UnitSystem.System } },
    });
  });
});
