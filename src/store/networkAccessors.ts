import { useStore } from './index';
import {
  isApiUnavailable as isApiUnavailableIn,
  shouldTreatAsOffline as shouldTreatAsOfflineIn,
} from './slices/networkSlice';

// The device's link and the API's reachability OUTSIDE React, by name. Read
// while rendering, one never re-renders when its value changes: a component
// reads `useAppStore`'s named hooks. Each reads when called.

/** The app's one answer to "are we offline?": queries read the cache, writes queue. */
export const isApiUnavailable = (): boolean =>
  isApiUnavailableIn(useStore.getState());

/** No device link, and nothing has proven the API reachable anyway. */
export const shouldTreatAsOffline = (): boolean =>
  shouldTreatAsOfflineIn(useStore.getState());

/** The device reports a link: transport's view, not the app's offline. */
export const isDeviceOnline = (): boolean => useStore.getState().isOnline;

/** The token refresh waits for a link: it is owed once the device is back. */
export const deferTokenRefresh = (): void => {
  useStore.getState().setNeedsTokenRefresh(true);
};
