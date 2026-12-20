import { handleStoreRehydration, useStore } from '../index';
import { Telemetry } from '#services/telemetry';
import { storage, zustandStorage } from '#store/deviceStorage';
import { requirePlatform } from '#platform/install';
import { telemetryDefaults } from '#store/slices/telemetrySlice';
import { deviceAt, IN_CHICAGO, IN_GERMANY } from '#/test-utils/deviceLocation';
import { usageDataConsented } from '#store/accessors';
import { STORAGE_KEY } from '#store/persistedKeys';
import type { User } from '#store/slices/authSlice';

const SIGNED_IN: User = {
  id: 'user-1',
  email: 'cook@example.com',
  isEmailVerified: true,
  isOnboarded: true,
};

describe('handleStoreRehydration', () => {
  it('recovers isHydrated and reports to telemetry when rehydration fails', async () => {
    useStore.setState({ isHydrated: false });

    const err = new Error('rehydrate boom');
    handleStoreRehydration(undefined, err);

    // isHydrated must flip even on failure, or RootNavigator hangs forever on
    // the loading screen (it gates first paint on isHydrated).
    expect(useStore.getState().isHydrated).toBe(true);
    expect(Telemetry.trackError).toHaveBeenCalledWith(
      'rehydrate boom',
      expect.objectContaining({ operation: 'storeHydration' }),
    );
  });

  describe('the telemetry flags', () => {
    const flagsOff = {
      isEnabled: false,
      enableMetrics: false,
      enableLogs: false,
    } as const;

    it('derives them from the build when hydration succeeds', () => {
      useStore.setState(flagsOff);

      handleStoreRehydration(undefined, undefined);

      expect(useStore.getState()).toMatchObject(telemetryDefaults());
    });

    it('derives them when hydration fails too', () => {
      useStore.setState(flagsOff);

      handleStoreRehydration(undefined, new Error('rehydrate boom'));

      expect(useStore.getState()).toMatchObject(telemetryDefaults());
    });

    it.each([
      ['succeeds', undefined],
      ['fails', new Error('rehydrate boom')],
    ])('reads where the device is when hydration %s', (_outcome, error) => {
      deviceAt(IN_CHICAGO);
      useStore.setState({ usageOptInRequired: true });

      handleStoreRehydration(undefined, error);
      jest.mocked(Intl.DateTimeFormat).mockRestore();

      expect(useStore.getState().usageOptInRequired).toBe(false);
    });
  });

  describe('a saved answer on usage data', () => {
    /** Launches the app there, over what the phone has saved. */
    const launch = async (place: typeof IN_CHICAGO, saved: string) => {
      useStore.setState(useStore.getInitialState(), true);
      await zustandStorage.setItem(STORAGE_KEY, saved);
      deviceAt(place);
      await useStore.persist.rehydrate();
    };
    const CUT_SHORT = '{"state":{"userConsent":fal';
    const recovery = jest.spyOn(storage, 'isRecovery');

    afterEach(() => {
      jest.mocked(Intl.DateTimeFormat).mockRestore();
      recovery.mockReturnValue(false);
    });

    it('counts as a no when it cannot be read, on later launches too', async () => {
      await launch(IN_CHICAGO, CUT_SHORT);
      expect(usageDataConsented()).toBe(false);

      await useStore.persist.rehydrate();

      expect(usageDataConsented()).toBe(false);
    });

    it('counts as a no while the encrypted store cannot be opened', async () => {
      recovery.mockReturnValue(true);
      const { version } = useStore.persist.getOptions();

      await launch(IN_CHICAGO, JSON.stringify({ state: {}, version }));

      expect(usageDataConsented()).toBe(false);
    });

    it('is asked for again where an opt-in is needed', async () => {
      await launch(IN_GERMANY, CUT_SHORT);

      expect(useStore.getState()).toMatchObject({
        userConsent: null,
        usageOptInRequired: true,
      });
    });
  });

  it('does not report to telemetry on successful rehydration', () => {
    jest.mocked(Telemetry.trackError).mockClear();

    const state = useStore.getState();
    handleStoreRehydration(state, undefined);

    expect(Telemetry.trackError).not.toHaveBeenCalled();
    expect(useStore.getState().isHydrated).toBe(true);
  });
});

describe('home selection readiness', () => {
  it('does not raise the flag from a restored home/pantry pair', () => {
    const setIsHomeSelectionReady = jest.fn();

    handleStoreRehydration(
      {
        ...useStore.getState(),
        selectedHomeId: 'home-1',
        selectedPantryId: 'pantry-1',
        setIsHomeSelectionReady,
      },
      undefined,
    );

    // Restored is not valid: the pair may name a home the account has since
    // left, and this flag is what opens the pantry query's gate.
    expect(setIsHomeSelectionReady).not.toHaveBeenCalled();
  });
});

/**
 * A keychain item outlives the app on iOS, so a reinstalled app can find a
 * previous owner's session tokens with no local state behind them. The
 * encrypted store opening empty is the signal that nothing stands behind them.
 */
describe('a fresh install does not resume a session', () => {
  const emptyStore = jest.spyOn(storage, 'openedWithEmptyStore');
  const recovery = jest.spyOn(storage, 'isRecovery');
  const secureStore = requirePlatform('secureStore');
  const clearTokens = jest.spyOn(secureStore, 'clearSessionTokens');
  const loadTokens = jest.spyOn(secureStore, 'loadSessionTokens');
  const parkRevocation = jest.spyOn(secureStore, 'addPendingRevocation');

  beforeEach(() => {
    jest.clearAllMocks();
    emptyStore.mockReturnValue(false);
    recovery.mockReturnValue(false);
    loadTokens.mockResolvedValue({ status: 'absent' });
  });

  it('clears stored tokens and never resumes them', async () => {
    emptyStore.mockReturnValue(true);
    const setTokens = jest.fn();
    useStore.setState({ isHydrated: false });

    handleStoreRehydration({ ...useStore.getState(), setTokens }, undefined);
    await new Promise(resolve => setImmediate(resolve));

    expect(clearTokens).toHaveBeenCalled();
    expect(setTokens).not.toHaveBeenCalled();
    expect(useStore.getState().isHydrated).toBe(true);
  });

  // Its lineage is still live server-side, and the server pushes to a live one.
  it('parks the abandoned session for revocation before clearing it', async () => {
    emptyStore.mockReturnValue(true);
    const tokens = { accessToken: 'a', refreshToken: 'r' };
    loadTokens.mockResolvedValue({ status: 'ok', tokens });
    const setTokens = jest.fn();

    handleStoreRehydration({ ...useStore.getState(), setTokens }, undefined);
    await new Promise(resolve => setImmediate(resolve));

    expect(parkRevocation).toHaveBeenCalledWith(tokens);
    expect(clearTokens).toHaveBeenCalled();
    expect(setTokens).not.toHaveBeenCalled();
  });

  // An upgrade discards an earlier build's store, its user with it, and the
  // keychain still holds that build's pair.
  it('parks the pair an earlier build left for revocation once its store is discarded', async () => {
    const tokens = { accessToken: 'a', refreshToken: 'r' };
    loadTokens.mockResolvedValue({ status: 'ok', tokens });
    useStore.setState(useStore.getInitialState(), true);
    await zustandStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: useStore.persist.getOptions().version! - 1,
        state: { user: SIGNED_IN, ...tokens },
      }),
    );

    await useStore.persist.rehydrate();
    await new Promise(resolve => setImmediate(resolve));

    expect(parkRevocation).toHaveBeenCalledWith(tokens);
    expect(clearTokens).toHaveBeenCalled();
    expect(useStore.getState()).toMatchObject({
      user: null,
      accessToken: null,
      isHydrated: true,
    });
  });

  // The device key was out: the session waits in the encrypted store, which
  // opens with its user once the key is back.
  it('keeps the pair on a launch quarantined in recovery storage', async () => {
    recovery.mockReturnValue(true);
    loadTokens.mockResolvedValue({
      status: 'ok',
      tokens: { accessToken: 'a', refreshToken: 'r' },
    });

    handleStoreRehydration(
      { ...useStore.getState(), user: null, setTokens: jest.fn() },
      undefined,
    );
    await new Promise(resolve => setImmediate(resolve));

    expect(parkRevocation).not.toHaveBeenCalled();
    expect(clearTokens).not.toHaveBeenCalled();
  });

  it('restores the session normally when the store has data', async () => {
    emptyStore.mockReturnValue(false);
    loadTokens.mockResolvedValue({
      status: 'ok',
      tokens: { accessToken: 'a', refreshToken: 'r' },
    });
    const setTokens = jest.fn();

    handleStoreRehydration(
      { ...useStore.getState(), user: SIGNED_IN, setTokens },
      undefined,
    );
    await new Promise(resolve => setImmediate(resolve));

    expect(clearTokens).not.toHaveBeenCalled();
    expect(setTokens).toHaveBeenCalled();
  });

  it('counts a pair resumed from the keychain as confirmed, so the blob drops it', async () => {
    loadTokens.mockResolvedValue({
      status: 'ok',
      tokens: { accessToken: 'kc-access', refreshToken: 'kc-refresh' },
    });
    useStore.setState({
      isHydrated: false,
      user: SIGNED_IN,
      accessToken: null,
      refreshToken: null,
      sessionTokensInKeychain: false,
    });
    const hydrated = new Promise<void>(resolve => {
      const stop = useStore.subscribe(
        state => state.isHydrated,
        isHydrated => {
          if (!isHydrated) return;
          stop();
          resolve();
        },
      );
    });

    handleStoreRehydration(useStore.getState(), undefined);
    await hydrated;

    const { partialize } = useStore.persist.getOptions();
    const written = partialize!(useStore.getState()) as Record<string, unknown>;
    expect(useStore.getState()).toMatchObject({
      accessToken: 'kc-access',
      sessionTokensInKeychain: true,
    });
    expect(written).not.toHaveProperty('accessToken');
    expect(written).not.toHaveProperty('refreshToken');
  });
});
