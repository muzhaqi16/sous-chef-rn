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
import { useUnitSystemAnswersFollowServer } from '#bootstrap/useUnitSystemAnswersFollowServer';
import { useAppSettings } from '../useAppSettings';

jest.mock('#store/useAppStore', () =>
  mockAppStore({ user: { id: 'user-1' } as never }),
);

const PICKER = 'consumptionUnitsForPantryItem({"pantryItemId":"p1"})';

/** A cache already holding one picker's answer, in the old unit system. */
const cacheWithPicker = () => {
  const cache = makeCache();
  cache.restore({ ROOT_QUERY: { __typename: 'Query', [PICKER]: [] } });
  return cache;
};

const holdsPicker = (cache: ReturnType<typeof makeCache>) =>
  PICKER in (cache.extract().ROOT_QUERY ?? {});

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

/** What the offline queue resolves with: no payload, no error. */
const queued = () => {
  const data: MockDataFor<typeof UpdateUserPreferencesDocument> = {
    updateSettings: null,
  };
  return recordMock(UpdateUserPreferencesDocument, { data });
};

const renderSettings = (
  cache: ReturnType<typeof makeCache>,
  mocks: ReturnType<typeof recordMock>[],
) =>
  renderHookWithApollo(
    () => {
      // The session's follower drops what the old unit system answered.
      useUnitSystemAnswersFollowServer();
      return useAppSettings();
    },
    {
      cache,
      operationMocks: mocks.map(mock => mock.mock),
    },
  );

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

  describe('a unit-system change', () => {
    it('drops the pickers once the server applies it', async () => {
      const cache = cacheWithPicker();
      holdAccount();
      const { result } = renderSettings(cache, [applied()]);
      expect(result.current.hasLoadedSettings).toBe(true);

      await drained(() =>
        result.current.updateAppSetting(
          'preferredUnitSystem',
          UnitSystem.Imperial,
        ),
      );

      expect(holdsPicker(cache)).toBe(false);
    });

    it('keeps them while the change waits in the queue', async () => {
      const cache = cacheWithPicker();
      holdAccount();
      const { result } = renderSettings(cache, [queued()]);
      expect(result.current.hasLoadedSettings).toBe(true);

      await drained(() =>
        result.current.updateAppSetting(
          'preferredUnitSystem',
          UnitSystem.Imperial,
        ),
      );

      expect(holdsPicker(cache)).toBe(true);
    });
  });

  it('keeps them for any other setting', async () => {
    const cache = cacheWithPicker();
    holdAccount();
    const { result } = renderSettings(cache, [applied(UnitSystem.Metric)]);
    expect(result.current.hasLoadedSettings).toBe(true);

    await drained(() => result.current.updateAppSetting('compactMode', true));

    expect(holdsPicker(cache)).toBe(true);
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
