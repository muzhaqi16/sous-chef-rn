import { useStore, type RootState } from './index';
import {
  holdsSessionTokens as holdsSessionTokensIn,
  isSignedIn,
  type TokenPairWrite,
} from './slices/authSlice';

// The session OUTSIDE React, by name. Read while rendering, one never
// re-renders when its value changes: a component reads `useAppStore`'s named
// hooks. Each reads when called.

/** The token requests carry; null when the session holds none. */
export const sessionAccessToken = (): string | null =>
  useStore.getState().accessToken;

/** The token a refresh presents; null when the session holds none. */
export const sessionRefreshToken = (): string | null =>
  useStore.getState().refreshToken;

/** The device holds a token of a session, access or refresh. */
export const holdsSessionTokens = (): boolean =>
  holdsSessionTokensIn(useStore.getState());

/** The account signed in with a token requests can carry now; else null. */
export const liveSessionUserId = (): string | null => {
  const state = useStore.getState();
  return isSignedIn(state) ? state.user.id : null;
};

/** Stores a token pair; `replaces` names the refresh token it renews. */
export const storeSessionTokens = (tokens: {
  accessToken?: string;
  refreshToken?: string;
  replaces?: string;
}): TokenPairWrite => useStore.getState().setTokens(tokens);

/** Ends the session: stops what runs for it, then clears what it held. */
export const endSession = (
  ...args: Parameters<RootState['endSession']>
): Promise<void> => useStore.getState().endSession(...args);

/** A refusal ends the session; any other failure defers the refresh. */
export const tokenRefreshFailed = (
  reason: 'auth_rejected' | 'network' | 'unknown',
): Promise<void> => useStore.getState().tokenRefreshFailed(reason);
