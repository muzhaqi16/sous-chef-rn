import { trackFunnelStep } from '#services/telemetry/growthEvents';
import { signedInUser } from '#store/sessionAccessors';
import type { TipFact } from '#store/slices/tutorialSlice';
import {
  hasSeenFeatureHint,
  hasTipFact,
  recordTipFact,
} from '#store/tipAccessors';

/**
 * Under Detox every hint reports as already shown: the overlay dims the screen
 * and swallows taps on a 2s delay, producing `View is not hittable` on every
 * tab. Deliberately NOT persisted — it suppresses display for this process only,
 * so a test that wants to assert the tutorial can still reset and drive it.
 */
let suppressedForE2E = false;

export const suppressFeatureHintsForE2E = (): void => {
  suppressedForE2E = true;
};

/** Under Detox: tips and the Getting started card stay out of the way. */
export const featureHintsSuppressed = (): boolean => suppressedForE2E;

/** Per account: each account on a device sees each hint once. */
export const hasFeatureHintBeenShown = (
  featureId: string,
  userId?: string,
): boolean => {
  if (suppressedForE2E) return true;
  return hasSeenFeatureHint(featureId, userId);
};

/** How soon after sign-up both first steps count as activation. */
const ACTIVATION_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Notes, for the signed-in account on this device, that it did this. An
 * account that has dated food in its pantry and has opened a recipe within
 * three days of sign-up has reached activation, sent once.
 */
export const noteTipFact = (fact: TipFact): void => {
  const user = signedInUser();
  if (!user) return;
  recordTipFact(user.id, fact);
  if (
    hasTipFact('activationReached', user.id) ||
    !hasTipFact('datedItem', user.id) ||
    !hasTipFact('recipeOpened', user.id)
  ) {
    return;
  }
  const createdAt = user.createdAt ? Date.parse(user.createdAt) : NaN;
  if (!(Date.now() - createdAt <= ACTIVATION_WINDOW_MS)) return;
  recordTipFact(user.id, 'activationReached');
  trackFunnelStep('activation_reached');
};
