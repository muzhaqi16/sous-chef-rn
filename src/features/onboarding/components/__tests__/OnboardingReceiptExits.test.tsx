'use no memo';
import React from 'react';
import { CommonActions } from '@react-navigation/native';
import { Pressable } from '#components/atoms/themedComponents';
import { Text } from '#components/atoms/Text';
import { render, screen, userEvent } from '@testing-library/react-native';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useStore } from '#store';
import { useReceiptFlowExits } from '#features/receipts/screens/receiptFlowExits';
import {
  initialOnboardingProgress,
  useOnboardingProgressStore,
} from '#features/onboarding/store/onboardingProgressStore';
import { OnboardingReceiptExits } from '../OnboardingReceiptExits';

jest.mock('#hooks/navigation/useAppNavigation');

/** Stands in for the scan and review screens, which call these exits. */
function Scanner() {
  const exits = useReceiptFlowExits();
  return (
    <>
      <Pressable onPress={() => exits?.toReview()}>
        <Text>review</Text>
      </Pressable>
      <Pressable onPress={() => exits?.close()}>
        <Text>close</Text>
      </Pressable>
      <Pressable onPress={() => exits?.added(3)}>
        <Text>add three</Text>
      </Pressable>
      <Pressable onPress={() => exits?.finished()}>
        <Text>finish</Text>
      </Pressable>
    </>
  );
}

const renderExits = () =>
  render(
    <OnboardingReceiptExits>
      <Scanner />
    </OnboardingReceiptExits>,
  );

beforeEach(() => {
  jest.clearAllMocks();
  useOnboardingProgressStore.setState({ ...initialOnboardingProgress });
  // The receipt step is shown only with a pantry to fill.
  useStore.setState({ selectedPantryId: 'pantry-1' });
});

afterEach(() => useStore.setState({ selectedPantryId: null }));

describe('OnboardingReceiptExits', () => {
  it("pushes onboarding's own review", async () => {
    const user = userEvent.setup();
    renderExits();

    await user.press(screen.getByText('review'));

    expect(CommonActions.navigate).toHaveBeenCalledWith(
      'OnboardingReceiptReview',
      undefined,
    );
  });

  it('closes back to the receipt step', async () => {
    const user = userEvent.setup();
    renderExits();

    await user.press(screen.getByText('close'));

    expect(useAppNavigation().goBack).toHaveBeenCalled();
  });

  it('counts every round a review adds', async () => {
    const user = userEvent.setup();
    renderExits();

    await user.press(screen.getByText('add three'));
    await user.press(screen.getByText('add three'));

    expect(useOnboardingProgressStore.getState().receiptItems).toBe(6);
  });

  it('ends the receipt step once the review is done', async () => {
    const user = userEvent.setup();
    renderExits();

    await user.press(screen.getByText('finish'));

    // The summary replaces the stack: there is no going back into the scan.
    expect(CommonActions.reset).toHaveBeenCalledWith({
      index: 0,
      routes: [{ name: 'OnboardingComplete' }],
    });
  });
});
