import { useStore } from './index';
import {
  isApiOutOfReach as isApiOutOfReachIn,
  isApiUnavailable as isApiUnavailableIn,
  shouldTreatAsOffline as shouldTreatAsOfflineIn,
  type UnavailableReason,
  unavailableReasonOf,
} from './slices/networkSlice';

// The device's link and the API's reachability OUTSIDE React, by name. Read
// while rendering, one never re-renders when its value changes: a component
// reads `useAppStore`'s named hooks. Each reads when called.

/** The app's one answer to "can the server be asked?": out of reach, or no account. */
export const isApiUnavailable = (): boolean =>
  isApiUnavailableIn(useStore.getState());

/** Why the server cannot be asked; null when it can. */
export const unavailableReason = (): UnavailableReason | null =>
  unavailableReasonOf(useStore.getState());

/** No connection, or the API proven down: what a sign-in asks, account or not. */
export const isApiOutOfReach = (): boolean =>
  isApiOutOfReachIn(useStore.getState());

/** No device link, and nothing has proven the API reachable anyway. */
export const shouldTreatAsOffline = (): boolean =>
  shouldTreatAsOfflineIn(useStore.getState());

/** The device reports a link: transport's view, not the app's offline. */
export const isDeviceOnline = (): boolean => useStore.getState().isOnline;

/** The token refresh waits for a link: it is owed once the device is back. */
export const deferTokenRefresh = (): void => {
  useStore.getState().setNeedsTokenRefresh(true);
};

/** The breaker's verdict on the API: reachable, proven down, or unknown (null). */
export const apiReachability = (): boolean | null =>
  useStore.getState().apiReachable;

/** Records the breaker's verdict on the API. */
export const recordApiReachability = (reachable: boolean | null): void => {
  useStore.getState().setApiReachable(reachable);
};

/** A token refresh waits for the device's link. */
export const isTokenRefreshDeferred = (): boolean =>
  useStore.getState().needsTokenRefresh;

/** The deferred token refresh ran: none is owed. */
export const settleDeferredTokenRefresh = (): void => {
  useStore.getState().setNeedsTokenRefresh(false);
};

/** The server refused this build as below its minimum version. */
export const isClientUpgradeRequired = (): boolean =>
  useStore.getState().clientUpgradeRequired;

/** Holds every request refused until the app is updated; raises the dialog. */
export const markClientUpgradeRequired = (): void => {
  useStore.getState().markClientUpgradeRequired();
};

/** The server's version gate admitted this build again. */
export const clearClientUpgradeRequired = (): void => {
  useStore.getState().clearClientUpgradeRequired();
};

/** Calls `listener` each time the API comes back from unavailable. */
export const watchApiReturns = (listener: () => void): (() => void) => {
  let wasUnavailable = isApiUnavailable();
  return useStore.subscribe(state => {
    const unavailable = isApiUnavailableIn(state);
    if (wasUnavailable && !unavailable) listener();
    wasUnavailable = unavailable;
  });
};
