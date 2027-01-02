import type { RootState } from './index';
import { TRANSIENT_UI_STATE } from './slices/uiSlice';
import { storage, zustandStorage } from '#store/deviceStorage';
import { phonePerson } from '#store/deviceProfile';
import { STORAGE_KEY } from '#store/persistedKeys';
import { requirePlatform } from '#platform/install';
import { runSessionTeardown } from './sessionTeardown';
import { whileSessionEnds } from './sessionEnding';
import { holdsSessionTokens } from './slices/authSlice';
import { resetSessionScopedStores } from './sessionScopedStores';
import { logger } from '#utils/environment';
import { getApolloResetBridge } from './apolloResetBridge';
import { MIRRORED_SETTINGS } from '#domain/serverSettings';
import { isRecord } from '#utils/isRecord';

const secureStore = () => requirePlatform('secureStore');

/**
 * What ended the session — log line only; `endSession` performs identical
 * cleanup for every value. `signed_out` is the person's own sign-out;
 * `session_revoked` is the subscription socket refused as unrecoverable
 * (close 4412).
 */
export type SessionEndReason =
  | 'signed_out'
  | 'refresh_rejected'
  | 'refresh_token_dead'
  | 'account_inactive'
  | 'session_revoked';

/**
 * A sign-out the person chose. It also hands the offline queue off — only a
 * deliberate sign-out may discard unsynced work — and routes to sign-in. The
 * hand-off is a callback because the queue cannot be imported here: it reads
 * the store this module builds.
 */
export interface SessionEndOptions {
  deliberate?: { handOffQueue?: () => void };
}

export interface ResetOptions {
  auth?: boolean;
  ui?: boolean;
  clearApolloCache?: boolean;
}

/** What a sign-in alone sets, and its signed-out values. */
const SIGN_IN_STATE = {
  user: null,
  deviceUpload: null,
  accessToken: null,
  refreshToken: null,
  // Left set, it claims a pair `clearAuthFromStorage` just removed.
  sessionTokensInKeychain: false,
} satisfies Partial<RootState>;

/**
 * The signed-in person's store fields and their signed-out values. The ONE list:
 * `resetStore` applies it in memory and `clearAuthFromStorage` deletes the same
 * keys from the blob, so the two cannot disagree. The reference caches are
 * deliberately absent — account-independent, clearing costs offline autocomplete.
 */
const SESSION_SCOPED_STATE = {
  ...SIGN_IN_STATE,
  // Navigation selections — the previous account's home/pantry/list ids.
  selectedHomeId: null,
  selectedPantryId: null,
  selectedShoppingListId: null,
  isListShownUnasked: false,
  selectedMealPlanId: null,
  mealPlanPickedOn: null,
  // Stop stale pantry queries hitting the previous account's home.
  isHomeSelectionReady: false,
  // The PREVIOUS account's settings. Login seeds them again from the server,
  // so the next person on a shared device starts from the defaults rather than
  // inheriting someone else's answers, or pricing their pantry in its currency.
  ...MIRRORED_SETTINGS,
} satisfies Partial<RootState>;

type SetState = (state: Partial<RootState>) => void;
type GetState = () => RootState;

let sessionEndInFlight: Promise<void> | null = null;

/**
 * What a sign-out adds to the end it joined. A sign-in after that end is a new
 * session, with nothing of the old one left to drop.
 */
const finishDeliberateEnd = async (
  get: GetState,
  deliberate: NonNullable<SessionEndOptions['deliberate']>,
): Promise<void> => {
  if (holdsSessionTokens(get())) return;
  await whileSessionEnds(async () => {
    deliberate.handOffQueue?.();
    get().setNavigationState('auth');
  });
};

const runSessionEnd = async (
  set: SetState,
  get: GetState,
  reason: SessionEndReason,
  options: SessionEndOptions | undefined,
): Promise<void> => {
  logger.info(`Session ended (${reason}) — clearing session`);

  // Every end gets identical cleanup — `reason` is for the log line, not to
  // branch on. The cache is cleared here as well as by the teardown's `apollo`
  // step, which swallows its own failures: the persisted blob holds the
  // signed-out account's entities and `cache-and-network` restores them on the
  // next sign-in.

  // Transports stop FIRST, so in-flight work is cancelled rather than re-fired
  // against cleared tokens (the endless-loading symptom). One scope over the
  // whole descent: a latched gate refuses the next sign-in until a restart.
  await whileSessionEnds(async () => {
    await runSessionTeardown();
    options?.deliberate?.handOffQueue?.();

    await createResetManager(set, get).resetStore({
      auth: true,
      ui: true,
      clearApolloCache: true,
    });
    // Signed in from a phone whose data hasn't left it: it is there to go back to.
    const person = get().deviceProfile ? null : phonePerson();
    if (person) set({ deviceProfile: person });
    if (person || options?.deliberate) get().setNavigationState('auth');
  });
};

export const createResetManager = (set: SetState, get: GetState) => ({
  resetStore: async (resetOptions: ResetOptions) => {
    const newState: Partial<RootState> = {};
    // A sign-in that failed beside a device profile leaves its person's own.
    const ended = get().deviceProfile ? SIGN_IN_STATE : SESSION_SCOPED_STATE;

    if (resetOptions.auth) {
      // The proactive refresh timer outlives the tokens it was scheduled for
      // and would fire against a cleared session.
      getApolloResetBridge()?.cancelTokenRefresh();

      Object.assign(newState, ended);

      // SESSION_SCOPED_STATE only reaches the ROOT store; feature-owned stores
      // register their own reset.
      if (ended === SESSION_SCOPED_STATE) resetSessionScopedStores();
    }

    if (resetOptions.ui) {
      Object.assign(newState, TRANSIENT_UI_STATE);
    }

    if (resetOptions.clearApolloCache) {
      // The persisted blob goes first, in its OWN try: it is the copy that
      // survives a restart, so sharing a try with the in-memory clear lets a
      // failure there leave the signed-out account's entities on disk.
      const apollo = getApolloResetBridge();
      try {
        apollo?.clearPersistedCache();
      } catch (error) {
        logger.error('Error clearing persisted Apollo cache:', error);
      }

      try {
        await apollo?.clearStore();
      } catch (error) {
        logger.error('Error clearing Apollo cache:', error);
      }
    }

    if (resetOptions.auth) {
      await clearAuthFromStorage(Object.keys(ended));
    }

    set(newState);
    set({ isHydrated: true });
  },

  endSession: async (reason: SessionEndReason, options?: SessionEndOptions) => {
    // Every transport reporting a dead session fires this unawaited; a second
    // pass would re-run the teardown under the gate the first one holds. A
    // sign-out joining a server end finds the session already gone, but still
    // does what only the person's choice may.
    if (sessionEndInFlight) {
      await sessionEndInFlight;
      if (options?.deliberate)
        await finishDeliberateEnd(get, options.deliberate);
      return;
    }

    sessionEndInFlight = runSessionEnd(set, get, reason, options);
    return sessionEndInFlight.finally(() => {
      sessionEndInFlight = null;
    });
  },

  tokenRefreshFailed: async (
    reason: 'auth_rejected' | 'network' | 'unknown',
  ) => {
    if (reason === 'auth_rejected') {
      const resetManager = createResetManager(set, get);
      await resetManager.endSession('refresh_rejected');
    } else {
      // Network or unknown: keep auth state, defer the refresh.
      set({ needsTokenRefresh: true });
    }
  },
});

const clearAuthFromStorage = async (keys: readonly string[]) => {
  try {
    // The session's tokens only: a stored sign-in (biometrics) outlives the
    // session, and only the biometric service removes it.
    await secureStore().clearSessionTokens();

    storage.remove('accessToken');
    storage.remove('refreshToken');

    const currentData = await zustandStorage.getItem(STORAGE_KEY);
    if (currentData) {
      const parsedData: unknown = JSON.parse(currentData);
      if (isRecord(parsedData) && isRecord(parsedData.state)) {
        const persistedState = parsedData.state;
        // The same keys `resetStore` clears in memory. Persist rewrites the
        // whole blob after `set(newState)`; this covers the window in between,
        // where a kill leaves this copy for the next person's session.
        for (const key of keys) {
          delete persistedState[key];
        }

        zustandStorage.setItem(STORAGE_KEY, JSON.stringify(parsedData));
      }
    }
  } catch (error) {
    logger.error('Error clearing auth from storage:', error);
  }
};
