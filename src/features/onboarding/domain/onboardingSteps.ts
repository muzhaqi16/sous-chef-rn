/** An onboarding screen: a step's own, or one opened inside a step. */
export type OnboardingStepId =
  | 'OnboardingSetup'
  | 'Household'
  | 'Dietary'
  | 'Receipt'
  | 'OnboardingReceiptScan'
  | 'OnboardingReceiptReview'
  | 'OnboardingComplete'
  | 'OnboardingStores';

/** What decides whether a step is shown to this user. */
export interface OnboardingStepContext {
  hasPantry: boolean;
  /** Set for a person with no account, whom no server answers. */
  withoutAccount?: boolean;
}

export interface OnboardingStep {
  id: OnboardingStepId;
  /** A question the user answers, counted in "Step 2 of 3". */
  numbered: boolean;
  /** Absent, the step is always shown. */
  shownWhen?: (context: OnboardingStepContext) => boolean;
  /** Screens inside the step, shown under its number. */
  subRoutes?: readonly OnboardingStepId[];
}

// The one definition of the flow, exported so nothing else declares a second.
// Currency is NOT a step: it is inferred from the device region on first
// sign-in (`deviceRegionCurrency`) and corrected in Profile, because asking it
// here costs a step to answer a question the device already answers.
export const ONBOARDING_STEPS: readonly OnboardingStep[] = [
  { id: 'OnboardingSetup', numbered: false },
  { id: 'Household', numbered: true },
  { id: 'Dietary', numbered: true },
  // Without a pantry (an invited user who made no home) there is none to stock,
  // and receipts and staples are read from the server.
  {
    id: 'Receipt',
    numbered: true,
    shownWhen: ({ hasPantry, withoutAccount }) => hasPantry && !withoutAccount,
    subRoutes: ['OnboardingReceiptScan', 'OnboardingReceiptReview'],
  },
  {
    id: 'OnboardingComplete',
    numbered: false,
    subRoutes: ['OnboardingStores'],
  },
];

/** The steps this user will see, in order. */
export const visibleOnboardingSteps = (
  context: OnboardingStepContext,
  steps: readonly OnboardingStep[] = ONBOARDING_STEPS,
): OnboardingStep[] => steps.filter(step => step.shownWhen?.(context) ?? true);

/** The step a screen belongs to: its own, or the one it was opened inside. */
export const stepOfRoute = (
  route: string,
  steps: readonly OnboardingStep[],
): OnboardingStep | undefined =>
  steps.find(
    step => step.id === route || step.subRoutes?.some(sub => sub === route),
  );

/** The step after this one; undefined on the last. */
export const stepAfter = (
  step: OnboardingStep,
  steps: readonly OnboardingStep[],
): OnboardingStep | undefined => steps[steps.indexOf(step) + 1];

/**
 * Where Back leads. A screen inside a step returns to the step; a step returns
 * only to a question, since setup has nothing to return to.
 */
export const stepBefore = (
  route: string,
  steps: readonly OnboardingStep[],
): OnboardingStep | undefined => {
  const current = stepOfRoute(route, steps);
  if (!current) return undefined;
  if (current.id !== route) return current;
  return steps
    .slice(0, steps.indexOf(current))
    .reverse()
    .find(step => step.numbered);
};

/**
 * A screen's place among the numbered steps this user will see; null for one
 * that is not a question, which shows no number.
 */
export function onboardingProgress(
  route: string,
  context: OnboardingStepContext,
  steps: readonly OnboardingStep[] = ONBOARDING_STEPS,
): { step: number; total: number } | null {
  const numbered = visibleOnboardingSteps(context, steps).filter(
    step => step.numbered,
  );
  const current = stepOfRoute(route, numbered);
  return current
    ? { step: numbered.indexOf(current) + 1, total: numbered.length }
    : null;
}
