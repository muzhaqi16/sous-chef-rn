import { act, renderHook, screen } from '@testing-library/react-native';
import {
  renderHookOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { counted } from '#/test-utils/countedEvents';
import { navigationRef } from '#services/NavigationService';
import { useStore } from '#store';
import {
  onboardingProgress,
  visibleOnboardingSteps,
  type OnboardingStep,
  type OnboardingStepId,
} from '#features/onboarding/domain/onboardingSteps';
import { useOnboardingStepContext } from '#features/onboarding/hooks/useOnboardingStepContext';
import { useOnboardingNavigation } from '../useOnboardingNavigation';
import {
  initialOnboardingProgress,
  useOnboardingProgressStore,
  useOnboardingSetupStore,
} from '#features/onboarding/store/onboardingProgressStore';

/** Every onboarding route, each a stand-in showing its name and params. */
const STEPS = {
  OnboardingSetup: standIn,
  Household: standIn,
  Dietary: standIn,
  Receipt: standIn,
  OnboardingReceiptScan: standIn,
  OnboardingReceiptReview: standIn,
  OnboardingComplete: standIn,
  OnboardingStores: standIn,
};

/** The hook on onboarding's route `at`, with `from` under it if given. */
const onStep = (at: OnboardingStepId, from?: OnboardingStepId) =>
  renderHookOnDevice(() => useOnboardingNavigation(), {
    route: { name: at },
    ...(from && { from: { name: from } }),
    screens: STEPS,
  });

/** Whether `step` is in the stack at all, shown or behind. */
const held = (step: string) =>
  screen.queryByText(step, { includeHiddenElements: true });

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({ selectedPantryId: 'pantry-1' });
  useOnboardingProgressStore.setState({ ...initialOnboardingProgress });
  useOnboardingSetupStore.setState({ setup: { kind: 'reading' } });
});

afterEach(() => useStore.setState({ selectedPantryId: null }));

describe('useOnboardingNavigation', () => {
  describe('navigateToNextStep', () => {
    it('replaces setup with the first question, so back never returns to it', async () => {
      const { result } = onStep('OnboardingSetup');

      // It first reads the stored progress, so the move follows a tick later.
      await act(async () => {
        result.current.navigateToNextStep('OnboardingSetup');
      });
      // The system's back: setup is not under the question to return to.
      act(() => {
        navigationRef.goBack();
      });

      expect(screen.getByText('Household')).toBeVisible();
    });

    it('reopens at the furthest question reached, the ones before it behind it, counted once', async () => {
      const { result } = onStep('OnboardingSetup');
      await act(async () => {
        result.current.navigateToNextStep('Household');
      });

      // The app restarts: setup runs again before the questions.
      await act(async () => {
        result.current.navigateToNextStep('OnboardingSetup');
      });

      expect(screen.getByText('Dietary')).toBeVisible();
      expect(held('Household')).not.toBeVisible();
      expect(counted('onboarding_step_reached')).toEqual([{ step: 'Dietary' }]);
    });

    it('keeps the furthest question when the user goes back', async () => {
      const { result } = onStep('OnboardingSetup');
      await act(async () => {
        result.current.navigateToNextStep('Dietary');
      });
      await act(async () => {
        result.current.navigateToNextStep('OnboardingSetup');
      });

      expect(useOnboardingProgressStore.getState().reachedStep).toBe('Receipt');
    });

    it('opens the summary in place of the questions', () => {
      const { result } = onStep('Receipt', 'Dietary');

      act(() => {
        result.current.navigateToNextStep('Receipt');
      });

      expect(screen.getByText('OnboardingComplete')).toBeVisible();
      expect(held('Dietary')).toBeNull();
      expect(counted('onboarding_step_reached')).toEqual([
        { step: 'OnboardingComplete' },
      ]);
    });

    it("finishes a sub-route's step as the step itself", () => {
      const { result } = onStep('OnboardingReceiptReview', 'Receipt');

      act(() => {
        result.current.navigateToNextStep('OnboardingReceiptReview');
      });

      expect(screen.getByText('OnboardingComplete')).toBeVisible();
      expect(held('Receipt')).toBeNull();
    });

    it('passes over the receipt step with no pantry to stock', () => {
      // Setup finished without a home: the user joins one by an invitation.
      useStore.setState({ selectedPantryId: null });
      useOnboardingSetupStore.setState({ setup: { kind: 'done' } });
      const { result } = onStep('Dietary', 'Household');

      act(() => {
        result.current.navigateToNextStep('Dietary');
      });

      expect(screen.getByText('OnboardingComplete')).toBeVisible();
      expect(held('Household')).toBeNull();
    });

    it('keeps the receipt step while setup is still making the pantry', () => {
      useStore.setState({ selectedPantryId: null });
      useOnboardingSetupStore.setState({
        setup: { kind: 'running', createMissingHome: true },
      });
      const { result } = onStep('Dietary');

      act(() => {
        result.current.navigateToNextStep('Dietary');
      });

      expect(screen.getByText('Receipt')).toBeVisible();
    });

    it('does nothing if already on the last step', () => {
      const { result } = onStep('OnboardingComplete', 'Receipt');

      act(() => {
        result.current.navigateToNextStep('OnboardingComplete');
      });

      expect(screen.queryByText('Receipt')).toBeNull();
      expect(held('OnboardingComplete')).toBeNull();
    });
  });

  describe('navigateToPreviousStep', () => {
    it('goes back to the previous question', () => {
      const { result } = onStep('Receipt', 'Dietary');

      act(() => {
        result.current.navigateToPreviousStep('Receipt');
      });

      expect(screen.getByText('Dietary')).toBeVisible();
    });

    it('goes back from a sub-route to its own step', () => {
      const { result } = onStep('OnboardingReceiptReview', 'Receipt');

      act(() => {
        result.current.navigateToPreviousStep('OnboardingReceiptReview');
      });

      expect(screen.getByText('Receipt')).toBeVisible();
    });

    it('never goes back to setup, which is not a question', () => {
      const { result } = onStep('Household', 'OnboardingSetup');

      act(() => {
        result.current.navigateToPreviousStep('Household');
      });

      expect(screen.queryByText('OnboardingSetup')).toBeNull();
    });
  });

  describe('navigateWithinStep', () => {
    it("opens the store picker for the user's home", () => {
      const { result } = onStep('OnboardingComplete');

      act(() => {
        result.current.navigateWithinStep('OnboardingStores', {
          homeId: 'home-1',
        });
      });

      expect(
        screen.getByText(standInText('OnboardingStores', { homeId: 'home-1' })),
      ).toBeVisible();
    });
  });
});

describe('the visible sequence', () => {
  // A step shown only with a pantry, between two always shown.
  const steps: OnboardingStep[] = [
    { id: 'OnboardingSetup', numbered: true },
    {
      id: 'Receipt',
      numbered: true,
      shownWhen: ({ hasPantry }) => hasPantry,
    },
    { id: 'OnboardingComplete', numbered: true },
  ];

  it('passes over a hidden step and does not count it', () => {
    const context = { hasPantry: false };

    expect(visibleOnboardingSteps(context, steps).map(step => step.id)).toEqual(
      ['OnboardingSetup', 'OnboardingComplete'],
    );
    expect(onboardingProgress('OnboardingComplete', context, steps)).toEqual({
      step: 2,
      total: 2,
    });
  });

  it('counts the step once it is shown', () => {
    expect(
      onboardingProgress('OnboardingComplete', { hasPantry: true }, steps),
    ).toEqual({ step: 3, total: 3 });
  });

  it("numbers a sub-route as its step, so the scanner reads the receipt step's number", () => {
    const context = { hasPantry: true };

    expect(onboardingProgress('OnboardingReceiptScan', context)).toEqual(
      onboardingProgress('Receipt', context),
    );
    expect(onboardingProgress('Receipt', context)).toEqual({
      step: 3,
      total: 3,
    });
  });

  it('reads "of 3" before setup has made the pantry', () => {
    useStore.setState({ selectedPantryId: null });
    const reading = renderHook(() => useOnboardingStepContext());
    expect(onboardingProgress('Household', reading.result.current)).toEqual({
      step: 1,
      total: 3,
    });

    act(() => {
      useOnboardingSetupStore.setState({
        setup: { kind: 'running', createMissingHome: true },
      });
    });
    expect(onboardingProgress('Dietary', reading.result.current)).toEqual({
      step: 2,
      total: 3,
    });
  });

  it('reads "Step 2 of 2" on the dietary step with no pantry', () => {
    expect(onboardingProgress('Dietary', { hasPantry: false })).toEqual({
      step: 2,
      total: 2,
    });
  });

  it('gives an unnumbered or unknown route no number', () => {
    // The real flow: setup and completion are not questions.
    expect(
      onboardingProgress('OnboardingSetup', { hasPantry: true }),
    ).toBeNull();
    expect(
      onboardingProgress('OnboardingComplete', { hasPantry: true }),
    ).toBeNull();
    expect(
      onboardingProgress('OnboardingStores', { hasPantry: true }),
    ).toBeNull();
    expect(onboardingProgress('SomewhereElse', { hasPantry: true })).toBeNull();
  });
});
