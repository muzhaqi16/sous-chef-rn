import { useStore } from './index';

// An account's sign-ins and the tutorial reset signal OUTSIDE React.

/** Tours on screen start over: Replay tips has cleared what they had shown. */
export const signalTutorialReset = (): void => {
  useStore.getState().bumpTutorialResetGeneration();
};

/** A sign-in here. */
export const recordSignIn = (userId: string): void => {
  useStore.getState().recordSignIn(userId);
};
