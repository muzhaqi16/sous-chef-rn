import { trackFunnelStep } from '#services/telemetry/growthEvents';
import { currentViewer } from '#store/sessionAccessors';
import {
  ACTIVATION_REACHED,
  activationKeys,
  hintKey,
  type ActivationStep,
} from '#entities/account/domain/tutorialProgress';
import {
  heldTutorialProgress,
  useChangeTutorialProgress,
  useTutorialProgress,
} from '#entities/account/tutorialProgressData';
import { holdsDatedFood } from '#entities/pantryItem/pantryItemData';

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

/** The signed-in account has been shown the hint, on any device. */
export const hasFeatureHintBeenShown = (featureId: string): boolean =>
  suppressedForE2E || heldTutorialProgress().keys.has(hintKey(featureId));

/**
 * Notes a step of a new account's activation, sent once it is reached. Dated
 * food is read from the pantries held.
 */
export function useNoteActivationStep(): (step: ActivationStep) => void {
  const changeProgress = useChangeTutorialProgress();
  return step => {
    const user = currentViewer();
    if (!user) return;
    const add = activationKeys({
      step,
      keys: heldTutorialProgress().keys,
      signedUpAt: user.createdAt,
      now: Date.now(),
      holdsDatedFood,
    });
    if (add.includes(ACTIVATION_REACHED)) trackFunnelStep('activation_reached');
    if (add.length > 0) changeProgress({ add });
  };
}

/** Whether the signed-in account has reached activation, live. */
export const useActivationReached = (): boolean =>
  useTutorialProgress().keys.has(ACTIVATION_REACHED);
