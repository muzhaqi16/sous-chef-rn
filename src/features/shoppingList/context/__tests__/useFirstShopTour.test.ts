import React from 'react';
import { act } from '@testing-library/react-native';
import type { TargetRect } from '#components/organisms/SpotlightCoachMark/SpotlightCoachMark';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { emitTutorialEvent } from '#domain/tutorialEvents';
import {
  startTutorialSession,
  tutorialSession,
} from '#hooks/app/tutorialSession';
import { GUIDE_TOURS } from '#domain/guides';
import { hasFeatureHintBeenShown } from '#hooks/settings/useFeatureHint';
import { hintKey } from '#entities/account/domain/tutorialProgress';
import { FIRST_SHOP_STEP, useFirstShopTour } from '../useFirstShopTour';
import {
  FirstShopTourProvider,
  useFirstShopTourContext,
} from '../FirstShopTourContext';

const rect: TargetRect = { x: 0, y: 0, width: 40, height: 40 };

type Input = Parameters<typeof useFirstShopTour>[0];
const baseInput: Input = {
  hasList: true,
  unpurchasedCount: 0,
  hasPurchasedToMove: false,
  addButtonRect: rect,
  isPaused: false,
  startDelay: 0,
};

/** The signed-in account, shown `shown` before. */
const signedIn = (shown: readonly string[] = []) =>
  anAccount({
    id: 'user-1',
    settings: { tutorialProgressKeys: shown.map(hintKey) },
  });

/** The tour for an account shown `shown` before; `again` keeps the device's. */
const renderTour = (
  input: Partial<Input> = {},
  { shown, again = false }: { shown?: readonly string[]; again?: boolean } = {},
) =>
  renderHookOnDevice((props: Input) => useFirstShopTour(props), {
    initialProps: { ...baseInput, ...input },
    seed: again ? [] : [signedIn(shown)],
  });

beforeEach(() => {
  startTutorialSession();
});

describe('useFirstShopTour', () => {
  it('The shopping guide: four tips or fewer, from + to putting away', () => {
    const shown = new Set<string>();
    const { result, rerender } = renderTour();
    const note = () => {
      const { currentStep, inlineStep } = result.current.guide;
      if (currentStep) shown.add(currentStep.featureId);
      if (inlineStep) shown.add(inlineStep.title);
    };

    note();
    expect(result.current.guide.currentStep?.featureId).toBe(
      FIRST_SHOP_STEP.add,
    );
    act(() => result.current.guide.advanceInPlace());

    note();
    expect(result.current.guide.inlineStep).not.toBeNull();
    act(() => emitTutorialEvent('list.itemAdded'));

    rerender({ ...baseInput, unpurchasedCount: 1 });
    act(() => result.current.registerRect('checkbox', rect));
    note();
    expect(result.current.guide.currentStep?.featureId).toBe(
      FIRST_SHOP_STEP.check,
    );
    act(() => result.current.guide.advanceInPlace());

    rerender({ ...baseInput, hasPurchasedToMove: true });
    expect(result.current.tabForGuide).toBe('purchased');
    act(() => result.current.noteTab('purchased'));
    act(() => result.current.registerRect('archiveIcon', rect));
    note();
    expect(result.current.guide.currentStep?.featureId).toBe(
      FIRST_SHOP_STEP.putAway,
    );
    act(() => emitTutorialEvent('list.movedToPantry'));

    expect(result.current.guide.currentStep).toBeNull();
    expect(shown.size).toBeLessThanOrEqual(4);
    for (const featureId of Object.values(FIRST_SHOP_STEP)) {
      expect(hasFeatureHintBeenShown(featureId)).toBe(true);
    }
  });

  it('lets a row’s target go while what is above the rows slides, and wants it again at rest', () => {
    const { result, rerender } = renderTour(
      { unpurchasedCount: 3 },
      {
        shown: Object.values(FIRST_SHOP_STEP),
      },
    );
    expect(result.current.wanted.itemCard).toBe(true);

    rerender({ ...baseInput, unpurchasedCount: 3, rowsMoving: true });
    expect(result.current.wanted.itemCard).toBe(false);

    rerender({ ...baseInput, unpurchasedCount: 3, rowsMoving: false });
    expect(result.current.wanted.itemCard).toBe(true);
  });

  it('Adding manually: an item added outside the suggestions continues the guide', () => {
    const { result } = renderTour();
    act(() => result.current.guide.advanceInPlace());
    expect(result.current.guide.inlineStep).not.toBeNull();

    // Every add path's writer emits this, "Add manually" included.
    act(() => emitTutorialEvent('list.itemAdded'));

    expect(result.current.guide.inlineStep).toBeNull();
    expect(hasFeatureHintBeenShown(FIRST_SHOP_STEP.pick)).toBe(true);
  });

  it('asks the first row for each target before its tip shows, so it registers in time', () => {
    const { result, rerender } = renderTour(
      { unpurchasedCount: 1 },
      { shown: [FIRST_SHOP_STEP.add, FIRST_SHOP_STEP.pick] },
    );

    expect(result.current.guide.currentStep).toBeNull();
    expect(result.current.wanted.checkbox).toBe(true);
    act(() => result.current.registerRect('checkbox', rect));
    expect(result.current.guide.currentStep?.featureId).toBe(
      FIRST_SHOP_STEP.check,
    );

    act(() => result.current.guide.advanceInPlace());
    expect(result.current.tabForGuide).toBeNull();
    rerender({ ...baseInput, hasPurchasedToMove: true });
    expect(result.current.tabForGuide).toBe('purchased');
    // Off screen until Purchased shows, so not measured before then.
    expect(result.current.wanted.archiveIcon).toBe(false);
    act(() => result.current.noteTab('purchased'));
    expect(result.current.wanted.archiveIcon).toBe(true);
  });

  it('Closing the app mid-tour: it resumes at the step reached, not done', () => {
    const first = renderTour();
    act(() => first.result.current.guide.advanceInPlace());
    act(() => emitTutorialEvent('list.itemAdded'));
    first.unmount();

    const again = renderTour({ unpurchasedCount: 1 }, { again: true });
    act(() => again.result.current.registerRect('checkbox', rect));

    expect(again.result.current.guide.currentStep?.featureId).toBe(
      FIRST_SHOP_STEP.check,
    );
    expect(hasFeatureHintBeenShown(FIRST_SHOP_STEP.putAway)).toBe(false);
  });

  it('shows the swipe tip once the list holds three items and the guide is done', () => {
    const { result, rerender } = renderTour(
      { unpurchasedCount: 2 },
      { shown: Object.values(FIRST_SHOP_STEP) },
    );
    expect(result.current.wanted.itemCard).toBe(false);

    // A completed list on screen has no rows to swipe.
    rerender({ ...baseInput, hasList: false, unpurchasedCount: 3 });
    expect(result.current.wanted.itemCard).toBe(false);

    rerender({ ...baseInput, unpurchasedCount: 3 });
    act(() => result.current.noteTab('purchased'));
    expect(result.current.wanted.itemCard).toBe(false);
    act(() => result.current.noteTab('shopping'));
    expect(result.current.wanted.itemCard).toBe(true);
    act(() => result.current.registerRect('itemCard', rect));

    expect(result.current.swipeTip.currentStep?.demo).toBe('swipe');
  });

  it('Items checked off a list: offers scanning the receipt once the guide is done', () => {
    const { result, rerender } = renderTour(
      {},
      { shown: [...Object.values(FIRST_SHOP_STEP), 'shopping_list_swipe'] },
    );
    expect(result.current.receiptTip.currentStep).toBeNull();

    rerender({ ...baseInput, hasList: false, hasPurchasedToMove: true });
    expect(result.current.receiptTip.currentStep).toBeNull();

    rerender({ ...baseInput, hasPurchasedToMove: true });

    expect(result.current.receiptTip.currentStep?.featureId).toBe(
      'list_receipt_offer',
    );
  });

  it('counts a row swiped open as the swipe tip done', () => {
    const { result } = renderHookOnDevice(useFirstShopTourContext, {
      seed: [signedIn(Object.values(FIRST_SHOP_STEP))],
      within: ({ children }) =>
        React.createElement(FirstShopTourProvider, {
          ...baseInput,
          unpurchasedCount: 3,
          children,
        }),
    });
    act(() => result.current?.registerRect('itemCard', rect));
    expect(result.current?.swipeTip.currentStep).not.toBeNull();

    act(() => emitTutorialEvent('list.rowSwiped'));

    expect(hasFeatureHintBeenShown('shopping_list_swipe')).toBe(true);
  });

  it('Shop from your list: started from the card, it shows how to add an item, waiting until one is', () => {
    act(() => tutorialSession.startGuide(GUIDE_TOURS.shop));
    const { result } = renderTour(
      {},
      { shown: ['shopping_interactive_tutorial'] },
    );

    expect(result.current.guide.currentStep?.featureId).toBe(
      FIRST_SHOP_STEP.add,
    );
    act(() => result.current.guide.advanceInPlace());
    expect(result.current.guide.inlineStep).not.toBeNull();
    act(() => tutorialSession.endGuide(GUIDE_TOURS.shop));
  });

  // A tour that cannot start shows nothing; only one showing holds the others.
  describe('a tip waits only for a tour that can show', () => {
    it('shows the swipe tip to someone who finished the earlier tutorial', () => {
      const { result } = renderTour(
        { unpurchasedCount: 3 },
        { shown: ['shopping_interactive_tutorial'] },
      );
      act(() => result.current.registerRect('itemCard', rect));

      expect(result.current.swipeTip.currentStep?.demo).toBe('swipe');
    });

    it('offers the receipt to someone who finished the earlier tutorial', () => {
      const { result } = renderTour(
        { hasPurchasedToMove: true },
        { shown: ['shopping_interactive_tutorial', 'shopping_list_swipe'] },
      );

      expect(result.current.receiptTip.currentStep?.featureId).toBe(
        'list_receipt_offer',
      );
    });

    it('offers no receipt without an account, which reading one needs', () => {
      const { result } = renderHookOnDevice(
        (props: Input) => useFirstShopTour(props),
        {
          initialProps: {
            ...baseInput,
            hasPurchasedToMove: true,
          },
          seed: [
            signedIn([
              ...Object.values(FIRST_SHOP_STEP),
              'shopping_list_swipe',
            ]),
            aDeviceProfile({ id: 'user-1' }),
          ],
        },
      );

      expect(result.current.guide.currentStep).toBeNull();
      expect(result.current.receiptTip.currentStep).toBeNull();
    });

    it('offers the receipt while the list is too short for the swipe tip', () => {
      const { result } = renderTour(
        { unpurchasedCount: 1, hasPurchasedToMove: true },
        { shown: Object.values(FIRST_SHOP_STEP) },
      );

      expect(result.current.receiptTip.currentStep?.featureId).toBe(
        'list_receipt_offer',
      );
    });
  });

  it('walks no one through the list again who finished its earlier tutorial', () => {
    const { result } = renderTour(
      {},
      { shown: ['shopping_interactive_tutorial'] },
    );

    expect(result.current.guide.currentStep).toBeNull();
  });
});
