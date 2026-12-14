import { handleStoreRehydration, useStore } from '../index';
import { errorService } from '#services/errorService';
import { storage } from '#store/deviceStorage';
import { requirePlatform } from '#platform/install';
import { telemetryDefaults } from '#store/slices/telemetrySlice';

jest.mock('#services/errorService');

describe('handleStoreRehydration', () => {
  it('recovers isHydrated and reports to telemetry when rehydration fails', async () => {
    useStore.setState({ isHydrated: false });

    const err = new Error('rehydrate boom');
    handleStoreRehydration(undefined, err);

    // isHydrated must flip even on failure, or RootNavigator hangs forever on
    // the loading screen (it gates first paint on isHydrated).
    expect(useStore.getState().isHydrated).toBe(true);
    expect(errorService.reportError).toHaveBeenCalledWith(err, {
      operation: 'storeHydration',
    });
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
  });

  it('does not report to telemetry on successful rehydration', () => {
    (errorService.reportError as jest.Mock).mockClear();

    const state = useStore.getState();
    handleStoreRehydration(state, undefined);

    expect(errorService.reportError).not.toHaveBeenCalled();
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
  const secureStore = requirePlatform('secureStore');
  const clearTokens = jest.spyOn(secureStore, 'clearSessionTokens');
  const loadTokens = jest.spyOn(secureStore, 'loadSessionTokens');
  const parkRevocation = jest.spyOn(secureStore, 'addPendingRevocation');

  beforeEach(() => {
    jest.clearAllMocks();
    emptyStore.mockReturnValue(false);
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

  it('restores the session normally when the store has data', async () => {
    emptyStore.mockReturnValue(false);
    loadTokens.mockResolvedValue({
      status: 'ok',
      tokens: { accessToken: 'a', refreshToken: 'r' },
    });
    const setTokens = jest.fn();

    handleStoreRehydration({ ...useStore.getState(), setTokens }, undefined);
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
