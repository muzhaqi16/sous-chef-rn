import { useStore, type RootState } from './index';
import {
  type AuthUserInput,
  type DeviceUploadView,
  holdsSessionTokens as holdsSessionTokensIn,
  isSignedIn,
  type TokenPairWrite,
  type User,
  viewerOf,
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

/** The signed-in account as the device holds it; null when no one is signed in. */
export const signedInUser = (): User | null => useStore.getState().user;

/** The person using the app, account or not; null when no one is. */
export const currentViewer = (): User | null => viewerOf(useStore.getState());

/** Starts a session; false when a session end still runs, and nothing is kept. */
export const startSession = (
  user: AuthUserInput,
  accessToken: string,
  refreshToken: string,
): boolean => useStore.getState().setAuth(user, accessToken, refreshToken);

/** Drops what a refused sign-in left, without ending a session. */
export const discardSignIn = (): void => {
  useStore.getState().clearAuth();
};

/** A sign-in or sign-up is waiting on the server. */
export const setSigningIn = (pending: boolean): void => {
  useStore.getState().setAuthIsLoading(pending);
};

/**
 * The person using the app without an account; null drops them from memory
 * alone, as their stored profile goes only once their rows have.
 */
export const setDeviceProfile = (profile: User | null): void => {
  useStore.getState().setDeviceProfile(profile);
};

/** Where the phone's own rows stand on their way to the account; null once they're gone. */
export const setDeviceUpload = (upload: DeviceUploadView | null): void => {
  useStore.getState().setDeviceUpload(upload);
};

/** Assigns `updates` onto the signed-in account as the device holds it. */
export const updateSignedInUser = (updates: Partial<User>): void => {
  useStore.getState().updateUser(updates);
};

/** Calls `onStart` as someone starts without an account; returns the stop. */
export const watchDeviceProfile = (onStart: () => void): (() => void) =>
  useStore.subscribe(
    state => state.deviceProfile?.id ?? null,
    id => {
      if (id) onStart();
    },
  );

/** Clears what the person using the app left: their stores, rows and cache. */
export const emptySession = (): Promise<void> =>
  useStore
    .getState()
    .resetStore({ auth: true, ui: true, clearApolloCache: true });
