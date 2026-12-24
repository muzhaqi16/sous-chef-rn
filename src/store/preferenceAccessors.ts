import { useStore } from './index';

// The device's preferences OUTSIDE React, by name. Each reads when called.

/** The currency money is shown in. */
export const preferredCurrency = (): string =>
  useStore.getState().preferredCurrency;

/** Shows money in `code` from now on. */
export const setPreferredCurrency = (code: string): void => {
  useStore.getState().setPreferredCurrency(code);
};
