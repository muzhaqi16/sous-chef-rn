import { useStore, type RootState } from './index';

// The device's stored sign-in (biometrics) OUTSIDE React, by name. Read while
// rendering, one never re-renders when its value changes. Each reads when called.

/** Whether the login screen offers the stored sign-in. */
export const recordStoredCredentials = (has: boolean): void => {
  useStore.getState().setHasStoredCredentials(has);
};

/** When a refused stored sign-in may be tried again; past it, at once. */
export const biometricHeldUntil = (): number =>
  useStore.getState().biometricRetryAt;

/** Holds the stored sign-in off after a refusal, for the server's wait if it named one. */
export const registerBiometricRefusal = (
  ...args: Parameters<RootState['registerBiometricRefusal']>
): void => {
  useStore.getState().registerBiometricRefusal(...args);
};

/** A stored sign-in went through: nothing holds the next one off. */
export const clearBiometricBackoff = (): void => {
  useStore.getState().clearBiometricBackoff();
};
