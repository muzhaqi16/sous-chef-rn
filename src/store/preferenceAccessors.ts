import { useStore } from './index';

// The device's preferences OUTSIDE React, by name. Each reads when called.

/** The person keeps haptic feedback on. */
export const isHapticFeedbackOn = (): boolean =>
  useStore.getState().hapticFeedbackEnabled;

/** Turns haptic feedback on or off. */
export const setHapticFeedbackOn = (enabled: boolean): void => {
  useStore.getState().setHapticFeedbackEnabled(enabled);
};

/** Calls `listener` with the haptic preference each time it changes. */
export const watchHapticFeedback = (
  listener: (enabled: boolean) => void,
): (() => void) =>
  useStore.subscribe(state => state.hapticFeedbackEnabled, listener);

/** The currency money is shown in. */
export const preferredCurrency = (): string =>
  useStore.getState().preferredCurrency;

/** Shows money in `code` from now on. */
export const setPreferredCurrency = (code: string): void => {
  useStore.getState().setPreferredCurrency(code);
};
