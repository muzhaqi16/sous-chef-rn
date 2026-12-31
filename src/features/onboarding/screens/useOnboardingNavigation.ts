import { CommonActions, StackActions } from '@react-navigation/native';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { logger } from '#utils/environment';
import type { OnboardingStackParams } from '#navigation/stacks/OnboardingStack';
import {
  stepAfter,
  stepBefore,
  stepOfRoute,
  visibleOnboardingSteps,
  type OnboardingStepId,
} from '#features/onboarding/domain/onboardingSteps';
import {
  countReached,
  routesToResume,
  useOnboardingStepContext,
} from '#features/onboarding/hooks/useOnboardingStepContext';

export function useOnboardingNavigation() {
  // The raw prop: this hook dispatches reset/navigate actions and reads the
  // stack state, none of which the typed wrapper's named methods express.
  const { navigation } = useAppNavigation();
  const steps = visibleOnboardingSteps(useOnboardingStepContext());

  const navigateToNextStep = (currentScreen: OnboardingStepId) => {
    const current = stepOfRoute(currentScreen, steps);
    if (!current) {
      logger.warn(`Onboarding step not in the flow: ${currentScreen}`);
      return;
    }
    const next = stepAfter(current, steps);
    if (!next) return;
    void countReached(next.id);

    // The completion screen replaces the stack, so there is no going back;
    // nor is there to setup, which has nothing to show once done.
    if (next.id === 'OnboardingComplete') {
      navigation.dispatch(
        CommonActions.reset({ index: 0, routes: [{ name: next.id }] }),
      );
    } else if (currentScreen === 'OnboardingSetup') {
      // The invitations' choice is made: on to the questions, reopening at
      // the furthest one reached before a restart.
      void routesToResume(next.id).then(routes => {
        navigation.dispatch(
          routes.length > 1
            ? CommonActions.reset({ index: routes.length - 1, routes })
            : StackActions.replace(next.id),
        );
      });
    } else {
      navigation.dispatch(CommonActions.navigate(next.id));
    }
  };

  const navigateToPreviousStep = (currentScreen: OnboardingStepId) => {
    const previous = stepBefore(currentScreen, steps);
    if (!previous) return;
    // `pop`: back to the step's own screen, with what it holds. A bare
    // navigate reuses only a route above this one, so it pushes a blank step.
    navigation.dispatch(
      CommonActions.navigate(previous.id, undefined, { pop: true }),
    );
  };

  /** Opens one of a step's sub-routes. */
  const navigateWithinStep = <Route extends OnboardingStepId>(
    subRoute: Route,
    params?: OnboardingStackParams[Route],
  ) => navigation.dispatch(CommonActions.navigate(subRoute, params));

  /** Opens an answered step from the summary; its save returns there. */
  const changeAnswer = (step: 'Dietary') =>
    navigation.dispatch(
      CommonActions.navigate(step, { returnTo: 'OnboardingComplete' }),
    );

  /** Back to the summary a changed answer was opened from. */
  const backToSummary = () => navigation.dispatch(StackActions.pop());

  return {
    navigateToNextStep,
    navigateToPreviousStep,
    navigateWithinStep,
    changeAnswer,
    backToSummary,
  };
}
