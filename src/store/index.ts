/**
 * Persistence is an explicit allowlist (`PERSISTED_KEYS`): a field is transient
 * until named there. Default-transient fails safe — a missed setting doesn't
 * survive restart, rather than a stale value overriding a code default forever.
 */

import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import { enableMapSet } from 'immer';
import { createJSONStorage, subscribeWithSelector } from 'zustand/middleware';

enableMapSet();
import type { AuthState } from './slices/authSlice';
import { createAuthSlice } from './slices/authSlice';
import { MIRRORED_SETTING_KEYS } from '#domain/serverSettings';
import type { PreferencesState } from './slices/preferencesSlice';
import { createPreferencesSlice } from './slices/preferencesSlice';
import type { AppState } from './slices/appSlice';
import { createAppSlice } from './slices/appSlice';
import type { UIState } from './slices/uiSlice';
import { createUISlice } from './slices/uiSlice';
import type { TutorialState } from './slices/tutorialSlice';
import { createTutorialSlice } from './slices/tutorialSlice';
import type {
  ResetOptions,
  SessionEndOptions,
  SessionEndReason,
} from './resetManager';
import { createResetManager } from './resetManager';

import type { NavigationState } from './slices/navigationSlice';
import { createNavigationSlice } from './slices/navigationSlice';
import type { TelemetryState } from './slices/telemetrySlice';
import {
  createTelemetrySlice,
  effectiveUsageConsent,
} from './slices/telemetrySlice';
import type { NetworkState } from './slices/networkSlice';
import { createNetworkSlice } from './slices/networkSlice';
import { storage, zustandStorage } from '#store/deviceStorage';
import { STORAGE_KEY } from '#store/persistedKeys';
import {
  phonePerson,
  storedDeviceProfile,
  storeDeviceProfile,
} from '#store/deviceProfile';
import { pickFresherSessionTokens } from '#services/auth/sessionTokens';
import { requirePlatform } from '#platform/install';
import { logger } from '#utils/environment';
import { errorService } from '#services/errorService';
import { setTelemetryStateSource } from '#services/telemetry/telemetryState';
import { hydrateWhenStarted, persistStore } from '#store/persistedStores';
import { handOffEarlierLanguagePick } from '#store/earlierLanguagePick';

const secureStore = () => requirePlatform('secureStore');

/**
 * Loads session tokens from the keychain (their persistence tier) before
 * flipping `isHydrated`, so the first authenticated paint sees the session.
 * The MMKV blob keeps a fallback pair until the keychain copy confirms.
 */
const hydrateSessionTokensThenFinish = async (
  state: RootState | undefined,
): Promise<void> => {
  // Tokens with no user stored behind them resume nothing: a keychain item
  // outlives a reinstall on iOS, and an upgrade discards an earlier build's
  // store. Their lineage is still live server-side and still a push target, so
  // it is parked for `POST /revoke` rather than only forgotten. Not on a launch
  // quarantined in recovery storage: its user waits in the encrypted store.
  if (!state?.user && !storage.isRecovery()) {
    const orphaned = await secureStore().loadSessionTokens();
    if (orphaned.status === 'ok') {
      await secureStore().addPendingRevocation(orphaned.tokens);
    }
    await secureStore().clearSessionTokens();
    state?.setHydrated(true);
    return;
  }

  const result = await secureStore().loadSessionTokens();
  if (result.status === 'ok') {
    const fallback =
      state?.accessToken && state.refreshToken
        ? { accessToken: state.accessToken, refreshToken: state.refreshToken }
        : null;
    const tokens = pickFresherSessionTokens(result.tokens, fallback);
    // setTokens schedules the proactive refresh and the keychain write-through.
    state?.setTokens(tokens);
    if (tokens === result.tokens) {
      state?.setSessionTokensInKeychain(true);
    }
  } else if (state?.accessToken && state.refreshToken) {
    // MMKV fallback: the write-through self-heals the keychain, and partialize
    // keeps this copy until `sessionTokensInKeychain` confirms.
    if (result.status === 'error') {
      logger.warn('Session token load failed; using the MMKV fallback session');
    }
    state.setTokens({
      accessToken: state.accessToken,
      refreshToken: state.refreshToken,
    });
  }
  state?.setHydrated(true);
};

/**
 * Before `isHydrated` flips, so the first paint is already this person's, or
 * the step taking their rows to the account they signed in to.
 */
const restoreDeviceProfile = (): void => {
  const stored = storedDeviceProfile();
  // One marked as leaving is finished as the replica opens, never resumed.
  if (!stored || stored.leaving) return;
  const { user, setDeviceProfile, setDeviceUpload } = useStore.getState();
  setDeviceProfile(phonePerson());
  const upload = stored.upload;
  if (user && upload?.userId === user.id) {
    setDeviceUpload({ account: upload.account, stage: upload.stage });
  }
};

/**
 * A saved answer on usage data that cannot be read may have been a no, so it
 * counts as one; a device that needs an opt-in is asked again instead.
 */
const declineUnreadUsageAnswer = (): void => {
  const { userConsent, usageOptInRequired, setUserConsent } =
    useStore.getState();
  if (userConsent === null && !usageOptInRequired) setUserConsent(false);
};

/**
 * Persist rehydration listener, extracted so it can be unit-tested directly.
 * On error it still flips `isHydrated`, or RootNavigator hangs on the loading
 * screen forever.
 */
export const handleStoreRehydration = (
  state: RootState | undefined,
  error: unknown,
): void => {
  restoreDeviceProfile();

  if (error) {
    // Recover first, so a throw in reporting cannot block the boot. The flags
    // still land before start-up reads them, in an effect after the re-render.
    useStore.getState().setHydrated(true);
    useStore.getState().applyTelemetryDefaults();
    // Saved with the defaults, which overwrite what could not be read.
    declineUnreadUsageAnswer();
    errorService.reportError(error, { operation: 'storeHydration' });
    return;
  }

  // Each launch derives the telemetry flags, before `isHydrated` flips.
  useStore.getState().applyTelemetryDefaults();
  // Quarantined: the answer waits in the encrypted store.
  if (storage.isRecovery()) declineUnreadUsageAnswer();

  void hydrateSessionTokensThenFinish(state);

  // Spans JS-bundle entry to this callback, so it is dominated by module
  // evaluation, not by store hydration (~5 ms of it). The name has to say so.
  const startTs = (globalThis as { __APP_START_TIMESTAMP?: number })
    .__APP_START_TIMESTAMP;
  if (startTs) {
    void import('#services/telemetry')
      .then(({ Telemetry }) => {
        Telemetry.histogram(
          'app_js_entry_to_store_ready_ms',
          Date.now() - startTs,
        );
      })
      .catch(error => logger.warn('Loading telemetry failed', error));
  }
};

interface ResetManagerState {
  resetStore: (options: ResetOptions) => Promise<void>;
  endSession: (
    reason: SessionEndReason,
    options?: SessionEndOptions,
  ) => Promise<void>;
  tokenRefreshFailed: (
    reason: 'auth_rejected' | 'network' | 'unknown',
  ) => Promise<void>;
}

export type RootState = AuthState &
  PreferencesState &
  AppState &
  NavigationState &
  UIState &
  TutorialState &
  TelemetryState &
  NetworkState &
  ResetManagerState;

/** Non-function fields of the store — the keys persistence has to classify. */
type StateDataKey = {
  [K in keyof RootState]-?: RootState[K] extends (...args: never[]) => unknown
    ? never
    : K;
}[keyof RootState];

/** Literal-preserving: infers argument literals and rejects non-data keys. */
const classifyKeys = <K extends StateDataKey>(
  ...keys: readonly K[]
): readonly K[] => keys;

/**
 * The only fields written to the MMKV blob. Genuine user data and user choices
 * only — never derived, session or lifecycle state. Shape locked by
 * `src/store/__tests__/persistOptions.test.ts`.
 */
const PERSISTED_KEYS = classifyKeys(
  // Auth. The token pair lives in the keychain; partialize re-adds it below
  // while that copy is unconfirmed.
  'user',
  'hasStoredCredentials',
  // Device-scoped, and deliberately NOT session-scoped: the server's per-device
  // attempt budget does not reset because somebody signed out.
  'biometricRetryAt',
  'biometricAttempts',

  // User preferences; how the app looks is the display store's, the language
  // the phone's.
  ...MIRRORED_SETTING_KEYS,
  'userPreferences',

  // Entity selections + navigation memory
  'selectedHomeId',
  'selectedPantryId',
  'selectedShoppingListId',
  'selectedMealPlanId',
  'mealPlanPickedOn',
  'navigationState',
  'userNavigationStates',

  // Per account on this install: its sign-ins, planned weeks, the push ask's
  // answer and its last pantry check.
  'loginCounts',
  'plannedWeekCounts',
  'pushAskAnswered',
  'pantryChecks',

  // Telemetry: the one real user choice (the feature flags are env-derived)
  'userConsent',
);

type PersistedKey = (typeof PERSISTED_KEYS)[number];

export { PERSISTED_KEYS };

// What `partialize` may write: the allowlist, and the token pair while the
// keychain copy is unconfirmed.
const STORED_KEYS: ReadonlySet<string> = new Set<string>([
  ...PERSISTED_KEYS,
  'accessToken',
  'refreshToken',
]);

/** A stored blob's fields the store still persists; a dropped key stays behind. */
const storedFields = (stored: unknown): Partial<RootState> =>
  typeof stored === 'object' && stored !== null
    ? Object.fromEntries(
        Object.entries(stored).filter(([key]) => STORED_KEYS.has(key)),
      )
    : {};

const pickPersisted = (
  state: RootState,
): Partial<Pick<RootState, PersistedKey>> => {
  const persisted: Partial<Pick<RootState, PersistedKey>> = {};
  for (const key of PERSISTED_KEYS) {
    assignKey(persisted, state, key);
  }
  return persisted;
};

// Separate generic so each assignment is typed per-key instead of as the
// intersection of all persisted value types.
const assignKey = <K extends PersistedKey>(
  target: Partial<Pick<RootState, PersistedKey>>,
  source: RootState,
  key: K,
): void => {
  target[key] = source[key];
};

export const useStore = create<RootState>()(
  subscribeWithSelector(
    persistStore(
      immer(
        // Wrap this in zustand's `logger(...)` to trace every state change.
        (set, get, store) => {
          const resetManager = createResetManager(set, get);

          return {
            ...createAuthSlice(set, get, store),
            ...createPreferencesSlice(set, get, store),
            ...createAppSlice(set, get, store),
            ...createNavigationSlice(set, get, store),
            ...createUISlice(set, get, store),
            ...createTutorialSlice(set, get, store),
            ...createTelemetrySlice(set, get, store),
            ...createNetworkSlice(set, get, store),
            ...resetManager,
          };
        },
      ),
      {
        name: STORAGE_KEY,
        version: 17,
        storage: createJSONStorage(() => zustandStorage),
        onRehydrateStorage: () => handleStoreRehydration,
        // Hydrated by `startPersistedStores()`: creating the store reads nothing.
        skipHydration: true,
        // An earlier build's blob is discarded, the upgrade starting fresh,
        // once the phone has taken over the language picked in it.
        migrate: stored => {
          handOffEarlierLanguagePick(stored);
          return {};
        },
        // zustand's default merge restores every stored key, a dropped one
        // included, until the next write leaves it out.
        merge: (stored, current) => ({ ...current, ...storedFields(stored) }),
        partialize: state => {
          // Only PERSISTED_KEYS data fields enter the blob; actions and
          // unclassified keys cannot leak in.
          const persisted = pickPersisted(state);

          // Losing both token tiers logs the user out, so the pair stays in the
          // blob while the keychain copy is unconfirmed. Never on the recovery
          // instance — that file is unencrypted at rest, so persisting tokens
          // there would defeat the fail-closed contract.
          if (
            !state.sessionTokensInKeychain &&
            state.accessToken &&
            state.refreshToken &&
            !storage.isRecovery()
          ) {
            return {
              ...persisted,
              accessToken: state.accessToken,
              refreshToken: state.refreshToken,
            };
          }
          return persisted;
        },
      },
    ),
  ),
);

hydrateWhenStarted(useStore);

// Every change, a name or finished onboarding included. Its end is
// `leaveDeviceProfile`'s, which forgets it only once its rows are gone.
useStore.subscribe(
  state => state.deviceProfile,
  profile => {
    if (profile) storeDeviceProfile(profile);
  },
);

setTelemetryStateSource({
  // `isHydrated` flips on a failed hydration too (persist's own signal does not),
  // so consent never stays unknown.
  consentKnown: () => useStore.getState().isHydrated,
  onConsentKnown: listener => {
    useStore.subscribe(
      state => state.isHydrated,
      isHydrated => {
        if (isHydrated) listener();
      },
    );
  },
  usageConsent: () => effectiveUsageConsent(useStore.getState()),
  isOnline: () => useStore.getState().isOnline,
});

/**
 * The store under a non-hook name: the React Compiler refuses a `use*` binding
 * passed as a value, so `useStoreWithEqualityFn(useStore, …)` bails.
 */
export const storeApi = useStore;
