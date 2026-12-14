import { useStore } from './index';
import { featureHintKey, type TipFact } from './slices/tutorialSlice';

// An account's tips and tours OUTSIDE React, by name. Each reads when called.

/** The account has been shown the hint `featureId` on this device. */
export const hasSeenFeatureHint = (
  featureId: string,
  userId?: string,
): boolean =>
  useStore.getState().featureHintsShown[featureHintKey(userId, featureId)] ??
  false;

export const markFeatureHintShown = (
  featureId: string,
  userId?: string,
): void => {
  useStore.getState().markFeatureHintShown(featureHintKey(userId, featureId));
};

/**
 * "Replay tips": every tour and tip for this account shows again. Other
 * accounts on the device keep their progress.
 */
export const replayTipsFor = (userId: string): void => {
  const store = useStore.getState();
  store.clearTipsFor(userId);
  store.bumpTutorialResetGeneration();
};

/** Notes that the account did `fact`; a fact is noted once. */
export const recordTipFact = (userId: string, fact: TipFact): void => {
  useStore.getState().noteTipFact(userId, fact);
};

export const hasTipFact = (fact: TipFact, userId?: string): boolean =>
  !!userId && (useStore.getState().tipFacts[userId] ?? []).includes(fact);

/** A sign-in here; `isOnboarded`: the account was already set up. */
export const recordSignIn = (userId: string, isOnboarded: boolean): void => {
  useStore.getState().recordSignIn(userId, isOnboarded);
};
