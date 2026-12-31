import React from 'react';
import { Pressable } from '#components/atoms/themedComponents';
import { Text } from '#components/atoms/Text';
import { screen, userEvent } from '@testing-library/react-native';
import { useStore } from '#store';
import { renderOnDevice, standIn } from '#/test-utils/builders/renderOnDevice';
import { useReceiptFlowExits } from '#features/receipts/screens/ReceiptFlowExitsContext';
import {
  initialOnboardingProgress,
  useOnboardingProgressStore,
} from '#features/onboarding/store/onboardingProgressStore';
import { OnboardingReceiptExits } from '../OnboardingReceiptExits';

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

/** The scan, opened from the receipt step, as onboarding's stack holds it. */
const renderExits = () =>
  renderOnDevice(
    <OnboardingReceiptExits>
      <Scanner />
    </OnboardingReceiptExits>,
    {
      route: { name: 'OnboardingReceiptScan' },
      from: { name: 'Receipt' },
      screens: {
        OnboardingReceiptReview: standIn,
        OnboardingComplete: standIn,
      },
    },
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

    expect(screen.getByText('OnboardingReceiptReview')).toBeVisible();
  });

  it('closes back to the receipt step', async () => {
    const user = userEvent.setup();
    renderExits();

    await user.press(screen.getByText('close'));

    expect(screen.getByText('Receipt')).toBeVisible();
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
    expect(screen.getByText('OnboardingComplete')).toBeVisible();
    expect(
      screen.queryByText('review', { includeHiddenElements: true }),
    ).toBeNull();
    expect(
      screen.queryByText('Receipt', { includeHiddenElements: true }),
    ).toBeNull();
  });
});
