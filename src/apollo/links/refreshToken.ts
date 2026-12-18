import { Observable } from '@apollo/client';
import type { ApolloLink } from '@apollo/client/link';
import { CombinedGraphQLErrors, ServerError } from '@apollo/client/errors';
import { logger } from '#utils/environment';
import { isNetworkError } from '#utils/isNetworkError';
import { backoffDelay, sleep } from '#utils/backoff';
import {
  isSessionEndingAuthCode,
  isSupersededRefreshCode,
} from '#apollo/utils/authErrorCodes';
import { SessionError } from '#apollo/utils/sessionError';
import { appliedPayload } from '#apollo/utils/mutationPayload';
import {
  ErrorCode,
  ErrorDisposition,
  TopLevelErrorCode,
} from '#graphql/generated/schemaTypes';
import { requirePlatform } from '#platform/install';
import { deferTokenRefresh } from '#store/networkAccessors';
import {
  sessionAccessToken,
  sessionRefreshToken,
  storeSessionTokens,
  tokenRefreshFailed,
} from '#store/sessionAccessors';
import { isSessionEnding } from '#store/sessionEnding';
import {
  RefreshTokenDocument,
  type RefreshTokenMutation,
} from '#operations/auth/auth.generated';
import {
  reconnectWebSocket,
  registerRotationGate,
  registerTokenRefresh,
} from './wsLink';
import { requireApolloClient } from '#apollo/clientRegistry';

// `refresh` returns a RefreshResult union, so a refusal resolves 200 with an
// error member as DATA; this carries its code out of the success path so the
// catch below classifies it like any other rejection.
class RefreshRejectedError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'RefreshRejectedError';
    this.code = code;
  }
}

// Both carriers of a refusal run through this one predicate. `UNAUTHENTICATED`
// arrives only on the top-level channel, so it is `TopLevelErrorCode`. By CODE
// only: message prose would read an expired invite as a dead session.
const UNAUTHENTICATED: string = TopLevelErrorCode.Unauthenticated;

const isSessionEndingGraphQLError = (e: {
  extensions?: { code?: unknown };
  message?: string;
}): boolean => {
  const rawCode = e.extensions?.code;
  const code = typeof rawCode === 'string' ? rawCode : '';
  return isSessionEndingAuthCode(code) || code === UNAUTHENTICATED;
};

// Apollo types context values `any`; an object is spread as the headers.
const isHeaderRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const setBearerHeader = (operation: ApolloLink.Operation, token: string) => {
  const headers: unknown = operation.getContext().headers;
  operation.setContext({
    headers: {
      ...(isHeaderRecord(headers) ? headers : undefined),
      authorization: `Bearer ${token}`,
    },
  });
};

// A genuine, server-confirmed refresh-token rejection (vs a network failure,
// which is handled separately and must preserve the cache). Checked only AFTER
// isNetworkError, so transient/offline failures never reach here.
const isAuthRejectionError = (error: unknown): boolean => {
  if (error instanceof RefreshRejectedError) {
    return isSessionEndingAuthCode(error.code);
  }
  if (ServerError.is(error)) {
    return error.statusCode === 401;
  }
  if (CombinedGraphQLErrors.is(error)) {
    return error.errors.some(isSessionEndingGraphQLError);
  }
  return false;
};

/** A socket handshake presenting the refresh token, until its ack or close. */
interface HandshakeHold {
  presented: string;
  released: Promise<void>;
  release: () => void;
}

// The one gate rotation passes, both ways: an HTTP refresh or a socket
// handshake holds it, and the other waits. Rotation is single-use, and two
// gates are what let the race in.
interface RefreshState {
  isRefreshing: boolean;
  refreshPromise: Promise<string | null> | null;
  handshake: HandshakeHold | null;
  retryCount: number;
  lastRefreshTime: number;
}

let refreshState: RefreshState = {
  isRefreshing: false,
  refreshPromise: null,
  handshake: null,
  retryCount: 0,
  lastRefreshTime: 0,
};

// A waiter settles with the leader's token or the leader's OWN error: the queue
// parks or withdraws a write by that error's classification, and a failure that
// is network for the leader must be network for every waiter too.
let refreshQueue: Array<(token: string | null, error?: unknown) => void> = [];

// Configuration
/**
 * Why a caller wants the refresh. Only `recovery` — the socket's 4403 fast
 * path, restoring a dropped connection — bypasses the new-rotation throttle.
 */
type RefreshReason = 'scheduled' | 'recovery';

const REFRESH_CONFIG = {
  MAX_RETRIES: 3,
  // Jittered: an outage fails every device's refresh at once, against an
  // endpoint with its own rate limit.
  RETRY_BACKOFF: { baseMs: 1000, jitter: 0.25 },
  MIN_REFRESH_INTERVAL: 5000, // Minimum time between refresh attempts
  // How long to give the winner of a rotation race to store its successor
  // before concluding there isn't one. Short, because the server's reuse grace
  // window is 10s and the successor is written the moment the winner resolves.
  SUPERSEDED_SETTLE_MS: 300,
};

const processQueue = (token: string | null, error?: unknown) => {
  const callbacks = [...refreshQueue];
  refreshQueue = [];

  callbacks.forEach(callback => {
    try {
      callback(token, error);
    } catch (error) {
      logger.error('Error processing refresh queue callback:', error);
    }
  });
};

const resetRefreshState = () => {
  refreshState = {
    isRefreshing: false,
    refreshPromise: null,
    handshake: refreshState.handshake,
    retryCount: 0,
    // Preserve lastRefreshTime so MIN_REFRESH_INTERVAL throttles across refresh
    // cycles. Logout clears it via clearRefreshState().
    lastRefreshTime: refreshState.lastRefreshTime,
  };
};

/**
 * The refresh token is never presented in the background, where the pair it
 * buys can be lost: a push runs overdue timers for moments, and RN's `fetch`
 * hands its answer over in a timer, which Android then stops until the app
 * returns. Killed before that, it relaunches on a spent token. (react-native 0.88.2)
 */
const isInBackground = (): boolean =>
  requirePlatform('appLifecycle').current() === 'background';

const returnToForeground = (): Promise<void> =>
  new Promise(resolve => {
    const unsubscribe = requirePlatform('appLifecycle').subscribe(state => {
      if (state !== 'active') return;
      unsubscribe();
      resolve();
    });
  });

/**
 * Takes the gate for a socket handshake presenting `presented`; null in the
 * background, or while an HTTP refresh or another handshake holds it. The
 * socket calls the release on the handshake's ack, once it stored any pair the
 * ack rotated, or its close.
 */
const holdForHandshake = (presented: string): (() => void) | null => {
  if (isInBackground()) return null;
  if (refreshState.isRefreshing || refreshState.handshake) return null;
  let open = () => {};
  const released = new Promise<void>(resolve => {
    open = resolve;
  });
  const hold: HandshakeHold = {
    presented,
    released,
    release: () => {
      if (refreshState.handshake === hold) refreshState.handshake = null;
      open();
    },
  };
  refreshState.handshake = hold;
  return hold.release;
};

/**
 * Waits out each handshake holding the gate. Resolves to the access token one
 * stored by rotating the pair it presented, or null once none holds the gate
 * and HTTP must rotate.
 */
const waitOutHandshakes = async (): Promise<string | null> => {
  for (let hold = refreshState.handshake; hold; hold = refreshState.handshake) {
    await hold.released;
    const stored = sessionRefreshToken();
    if (stored && stored !== hold.presented) return sessionAccessToken();
  }
  return null;
};

const canAttemptRefresh = (): boolean => {
  const now = Date.now();
  const timeSinceLastRefresh = now - refreshState.lastRefreshTime;

  // Prevent too frequent refresh attempts
  if (timeSinceLastRefresh < REFRESH_CONFIG.MIN_REFRESH_INTERVAL) {
    logger.warn('Token refresh attempted too soon, throttling');
    return false;
  }

  // Check retry limit
  if (refreshState.retryCount >= REFRESH_CONFIG.MAX_RETRIES) {
    logger.error('Max token refresh retries exceeded');
    return false;
  }

  return true;
};

/**
 * A refresh that failed on neither the credential nor the network: the session
 * stands and the refresh is deferred. Transient, so every write waiting on it is
 * deferred to the next drain — the raw error's code (or none) would withdraw it.
 */
const deferredRefreshError = () =>
  new SessionError(
    TopLevelErrorCode.ServiceUnavailable,
    'Token refresh deferred',
    ErrorDisposition.Retry,
  );

/**
 * Recovers from a lost rotation, retrying ONLY once a DIFFERENT token is
 * stored: re-sending the spent one past the reuse grace window reads as
 * compromise and revokes the whole lineage. One delayed re-check, then defer.
 */
const retryWithSuccessorToken = async (
  presentedToken: string,
): Promise<string | null> => {
  const hasSuccessor = () => {
    const stored = sessionRefreshToken();
    return !!stored && stored !== presentedToken;
  };

  if (!hasSuccessor()) {
    await sleep(REFRESH_CONFIG.SUPERSEDED_SETTLE_MS);
  }

  if (!hasSuccessor()) {
    logger.error(
      'Refresh token was superseded but no successor was stored, deferring token refresh',
    );
    void tokenRefreshFailed('unknown');
    throw new SessionError(
      ErrorCode.AuthRefreshTokenSuperseded,
      'Refresh token superseded with no successor available',
    );
  }

  if (refreshState.retryCount >= REFRESH_CONFIG.MAX_RETRIES) {
    logger.error(
      'Refresh token superseded repeatedly, deferring token refresh',
    );
    void tokenRefreshFailed('unknown');
    throw new SessionError(
      ErrorCode.AuthRefreshTokenSuperseded,
      'Refresh token superseded after max retries',
    );
  }

  logger.info(
    'Refresh token was superseded by a concurrent rotation, retrying with the successor',
  );
  return performTokenRefresh();
};

const performTokenRefresh = async (): Promise<string | null> => {
  if (isInBackground()) await returnToForeground();
  const refreshToken = sessionRefreshToken();

  if (!refreshToken) {
    logger.error('Token refresh failed: No refresh token available');
    deferTokenRefresh();
    // INVALID, not MISSING: `isAuthRefusalCode` unions session-ending,
    // refreshable and superseded — `AUTH_REFRESH_TOKEN_MISSING` is in none of
    // them, so it would classify `unknown` and withdraw the queued write.
    throw new SessionError(
      ErrorCode.AuthRefreshTokenInvalid,
      'No refresh token available',
    );
  }

  refreshState.lastRefreshTime = Date.now();
  refreshState.retryCount++;

  try {
    logger.info(
      `Attempting token refresh (attempt ${refreshState.retryCount}/${REFRESH_CONFIG.MAX_RETRIES})`,
    );

    const apolloClient = requireApolloClient();

    // `errorPolicy: 'none'` types `data` as present, but a `{"data": null}`
    // response carries no errors to reject on and resolves here, so the read
    // below must still reach the CODED throw rather than a TypeError.
    const response: { data?: RefreshTokenMutation } = await apolloClient.mutate(
      {
        mutation: RefreshTokenDocument,
        variables: { input: { token: refreshToken } },
        // 'none', not the global 'all', so the mutation REJECTS and the catch
        // below classifies the real error; under 'all' every failure, genuine
        // 401s included, collapses into 'unknown' and never signs out.
        errorPolicy: 'none',
        context: { skipErrorLink: true },
      },
    );

    const payload = response.data?.refresh;
    if (payload && 'code' in payload) {
      // Rethrown with its code so the catch tells a dead session (sign out)
      // from a transient refusal (defer); a bare throw would strand the user on
      // an unusable access token.
      throw new RefreshRejectedError(payload.code, payload.message);
    }
    const session = appliedPayload(response.data)?.session;
    if (!session?.accessToken || !session.refreshToken) {
      // A refresh that returned no tokens cannot continue the session. Coded
      // so a queued write parks rather than being destroyed by a malformed
      // response the server never judged it on.
      throw new SessionError(
        ErrorCode.AuthRefreshTokenInvalid,
        'Invalid refresh response: Missing tokens',
      );
    }

    const { accessToken: newToken, refreshToken: newRefreshToken } = session;

    const write = storeSessionTokens({
      accessToken: newToken,
      refreshToken: newRefreshToken,
      replaces: refreshToken,
    });
    if (write === 'outlived') return null;
    // Started before the sign-out: the pair serves only the request awaiting
    // it, and a re-dial would reopen the socket the teardown drops.
    if (write === 'session_ending') return newToken;

    // Re-dial so the socket presents the token just stored.
    // `reconnectWebSocket` coalesces a burst on its own; no guard is needed here.
    try {
      reconnectWebSocket();
    } catch (wsError) {
      logger.warn('WebSocket reconnection failed:', wsError);
      // Don't fail the entire refresh for WebSocket issues
    }

    // Reset retry count on successful refresh
    refreshState.retryCount = 0;
    logger.info('Token refresh successful');

    return newToken;
  } catch (error) {
    logger.error(
      `Token refresh failed (attempt ${refreshState.retryCount}):`,
      error,
    );

    // A union-member refusal is classified by its code: the server answered,
    // so this is by construction not a network failure.
    if (error instanceof RefreshRejectedError) {
      if (isSupersededRefreshCode(error.code)) {
        return retryWithSuccessorToken(refreshToken);
      }

      if (isAuthRejectionError(error)) {
        logger.info(
          `Refresh rejected by the server (${error.code}), triggering logout with cache clear`,
        );
        void tokenRefreshFailed('auth_rejected');
        // OUR message, the server's CODE: without the code the offline queue
        // reads a rejected refresh as a permanent failure and WITHDRAWS the
        // queued write instead of parking it for the next sign-in.
        throw new RefreshRejectedError(error.code, 'Refresh token expired');
      }

      logger.error(
        `Refresh rejected by the server (${error.code}), deferring token refresh`,
      );
      void tokenRefreshFailed('unknown');
      throw deferredRefreshError();
    }

    // IMPORTANT: Check network errors FIRST before auth errors
    // This prevents offline scenarios from incorrectly clearing the cache
    const isNetworkFailure = isNetworkError(error);

    if (isNetworkFailure) {
      logger.warn(
        `Token refresh failed due to network error (attempt ${refreshState.retryCount}/${REFRESH_CONFIG.MAX_RETRIES}), cache will be preserved:`,
        error,
      );

      // For network errors, we retry but DON'T trigger logout after max retries
      if (refreshState.retryCount < REFRESH_CONFIG.MAX_RETRIES) {
        const delay = backoffDelay(
          refreshState.retryCount - 1,
          REFRESH_CONFIG.RETRY_BACKOFF,
        );
        logger.info(`Will retry token refresh in ${delay}ms`);

        await sleep(delay);
        return performTokenRefresh(); // Recursive retry
      }

      // Max retries exceeded - preserve cache, don't logout
      logger.warn(
        'Token refresh failed due to network error after max retries, preserving cache for offline usage',
      );
      throw error; // Just fail the operation, don't trigger session expiry
    }

    // ONLY check for auth errors if NOT a network error
    if (isAuthRejectionError(error)) {
      logger.info(
        'Refresh token expired (genuine auth error), triggering logout with cache clear',
      );
      void tokenRefreshFailed('auth_rejected');
      // Coded for the same reason as the branch above: the queue parks an
      // `auth` failure and withdraws an uncoded one. This path has no code of
      // its own, so it names the refusal it just classified.
      throw new RefreshRejectedError(
        ErrorCode.AuthRefreshTokenInvalid,
        'Refresh token expired',
      );
    }

    // Unknown error after max retries — preserve auth state, defer refresh
    logger.error(
      'Max token refresh retries exceeded for unknown error, deferring token refresh',
    );
    void tokenRefreshFailed('unknown');
    // A SessionError was coded above, inside the try; keep its verdict.
    throw error instanceof SessionError ? error : deferredRefreshError();
  }
};

export const attemptTokenRefresh = (
  operation: ApolloLink.Operation,
  forward: ApolloLink.ForwardFunction,
): Observable<ApolloLink.Result> => {
  return new Observable<ApolloLink.Result>(observer => {
    const resend = (token: string) => {
      setBearerHeader(operation, token);
      forward(operation).subscribe(observer);
    };

    const refresh = () => {
      // If already refreshing, join the existing promise (don't throttle these)
      if (refreshState.isRefreshing && refreshState.refreshPromise) {
        refreshQueue.push((token: string | null, error?: unknown) => {
          if (token) {
            resend(token);
          } else {
            observer.error(
              error ??
                new SessionError(
                  ErrorCode.AuthRefreshTokenInvalid,
                  'Token refresh failed',
                ),
            );
          }
        });
        return;
      }

      // Within MIN_REFRESH_INTERVAL or out of budget: one more pass with
      // skipErrorLink instead of another refresh, so a repeat 401 surfaces
      // rather than looping back into this link.
      if (!canAttemptRefresh()) {
        operation.setContext({ skipErrorLink: true });
        forward(operation).subscribe(observer);
        return;
      }

      // Start new refresh process
      refreshState.isRefreshing = true;
      refreshState.refreshPromise = performTokenRefresh();

      // Reset and drain in one synchronous settle handler, so a concurrent 401
      // either joins the queue before this runs or sees isRefreshing cleared and
      // starts its own refresh, never hanging on a drained queue.
      refreshState.refreshPromise.then(
        newToken => {
          resetRefreshState();
          if (newToken) {
            processQueue(newToken);
            resend(newToken);
          } else {
            const noToken = new SessionError(
              ErrorCode.AuthRefreshTokenInvalid,
              'Token refresh returned no token',
            );
            processQueue(null, noToken);
            observer.error(noToken);
          }
        },
        error => {
          resetRefreshState();
          processQueue(null, error);
          observer.error(error);
        },
      );
    };

    // A handshake presenting the refresh token holds the gate: send on the
    // pair it rotated, or refresh once it rotated none.
    if (refreshState.handshake) {
      void waitOutHandshakes().then(rotated => {
        if (rotated) resend(rotated);
        else refresh();
      });
      return;
    }
    refresh();
  });
};

// Export for testing and monitoring
export const getRefreshState = () => ({ ...refreshState });

// Full reset for logout: zeroes lastRefreshTime so the next session can refresh
// immediately, drops any queued joiners and releases a handshake's hold.
export const clearRefreshState = () => {
  refreshState.handshake?.release();
  refreshState = {
    isRefreshing: false,
    refreshPromise: null,
    handshake: null,
    retryCount: 0,
    lastRefreshTime: 0,
  };
  refreshQueue = [];
};

/**
 * Proactive refresh, driven by the scheduler before expiry so a 401 never
 * reaches the user. If it fails, the reactive path (errorLink) still handles
 * expiry on the next request.
 */
export const proactiveTokenRefresh = async (
  options: { reason?: RefreshReason } = {},
): Promise<string | null> => {
  logger.info('[ProactiveRefresh] Starting proactive token refresh');

  // Check if already refreshing (shouldn't happen with proactive, but safety check)
  if (refreshState.isRefreshing && refreshState.refreshPromise) {
    logger.info(
      '[ProactiveRefresh] Already refreshing, returning existing promise',
    );
    // Resolve, never reject — the contract the owner's branch honours.
    // `performTokenRefresh` throws, so a raw hand-back fails the joiner.
    let joined: string | null = null;
    try {
      joined = await refreshState.refreshPromise;
    } catch (error) {
      logger.error('[ProactiveRefresh] Joined refresh failed:', error);
    }
    return joined;
  }

  if (isSessionEnding()) return null;

  // A handshake presenting the refresh token holds the gate: its pair, or a
  // rotation once it rotated none, which another caller may have opened since.
  if (refreshState.handshake) {
    return (await waitOutHandshakes()) ?? proactiveTokenRefresh(options);
  }

  // Only a caller opening a NEW rotation is throttled. RECOVERY is exempt: the
  // socket's 4403 path cannot tell a throttled `null` from a failed one.
  if (options.reason !== 'recovery' && !canAttemptRefresh()) {
    return null;
  }

  // Start refresh process
  refreshState.isRefreshing = true;
  refreshState.refreshPromise = performTokenRefresh();

  try {
    const newToken = await refreshState.refreshPromise;
    processQueue(newToken);
    logger.info('[ProactiveRefresh] Successfully completed');
    return newToken;
  } catch (error) {
    processQueue(null, error);
    logger.error('[ProactiveRefresh] Failed:', error);
    // Don't rethrow - reactive refresh will handle it if needed
    return null;
  } finally {
    resetRefreshState();
  }
};

// The 4403 close handler's fast path to a fresh access token before the
// socket's backoff elapses; the re-dial's `connectionParams` is the recovery,
// so a failure here is survivable. Registered, as wsLink importing this cycles.
registerTokenRefresh(() => proactiveTokenRefresh({ reason: 'recovery' }));

// The socket's side of the gate: a dial waits out an HTTP refresh in flight,
// and its handshake holds the gate while it presents the refresh token.
registerRotationGate({
  settled: () => refreshState.refreshPromise?.catch(() => null),
  holdForHandshake,
});
