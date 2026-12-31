import {
  visibleOnboardingSteps,
  type OnboardingStepContext,
  type OnboardingStepId,
} from '#features/onboarding/domain/onboardingSteps';
import {
  onboardingSetupStatus,
  recordReachedStep,
  setupExpectsPantry,
  storedResumableStep,
  useOnboardingSetupStatus,
  type ResumableOnboardingStep,
} from '#features/onboarding/store/onboardingProgressStore';
import { Telemetry } from '#services/telemetry';
import { selectedPantryId, usesWithoutAccount } from '#store/accessors';
import { useSelectedPantryId, useUsesWithoutAccount } from '#store/useAppStore';

/**
 * What decides which steps this user sees, read from the session. A pantry
 * setup is still making counts, so the step total does not change under them.
 */
export function useOnboardingStepContext(): OnboardingStepContext {
  const setup = useOnboardingSetupStatus();
  return {
    hasPantry: !!useSelectedPantryId() || setupExpectsPantry(setup),
    withoutAccount: useUsesWithoutAccount(),
  };
}

/** The same, read outside React at the moment of a navigation. */
const currentStepContext = (): OnboardingStepContext => ({
  hasPantry:
    !!selectedPantryId() || setupExpectsPantry(onboardingSetupStatus()),
  withoutAccount: usesWithoutAccount(),
});

/**
 * The questions from `first` up to the furthest reached before a restart, so
 * the flow reopens there with the earlier ones behind it for Back.
 */
export async function routesToResume(
  first: OnboardingStepId,
): Promise<{ name: OnboardingStepId }[]> {
  const resume = await storedResumableStep();
  const live = visibleOnboardingSteps(currentStepContext());
  const from = live.findIndex(step => step.id === first);
  const resumeIndex = resume ? live.findIndex(step => step.id === resume) : -1;
  return live
    .slice(from, Math.max(resumeIndex, from) + 1)
    .filter(step => step.numbered)
    .map(step => ({ name: step.id }));
}

const isResumable = (id: OnboardingStepId): id is ResumableOnboardingStep =>
  id === 'Household' || id === 'Dietary' || id === 'Receipt';

/** Records the step as reached, and counts it the first time. */
export async function countReached(step: OnboardingStepId): Promise<void> {
  if (isResumable(step)) {
    if (!(await recordReachedStep(step))) return;
  } else if (step !== 'OnboardingComplete') return;
  Telemetry.trackEvent('onboarding_step_reached', { step });
}
