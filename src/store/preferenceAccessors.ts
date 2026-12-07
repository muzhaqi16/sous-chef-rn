import { useStore } from './index';
import type {
  PantrySortDirection,
  PantrySortOption,
} from './slices/preferenceTypes';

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

/** The language the person picked; undefined follows the device's. */
export const chosenLanguage = (): string | undefined =>
  useStore.getState().language;

/** Sorts the pantry by `option`. */
export const setPantrySortOption = (option: PantrySortOption): void => {
  useStore.getState().setPantrySortOption(option);
};

/** Sorts the pantry in `direction`. */
export const setPantrySortDirection = (
  direction: PantrySortDirection,
): void => {
  useStore.getState().setPantrySortDirection(direction);
};
