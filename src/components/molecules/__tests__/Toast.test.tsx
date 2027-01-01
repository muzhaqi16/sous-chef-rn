import React from 'react';
import {
  act,
  render,
  screen,
  userEvent,
  within,
} from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';
import { usePanGesture } from 'react-native-gesture-handler';
import { withSpring } from 'react-native-reanimated';
import { Text } from '#components/atoms/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { windowIs } from '#/test-utils/deviceWindow';
import { trigger as buzz } from 'react-native-haptic-feedback';
import { ToastProvider } from '../Toast';
import type {
  ToastOptions,
  ToastPresenter,
  ToastType,
} from '#platform/presenters';
import { toastHoldMs } from '#platform/presenters';
import { requirePlatform } from '#platform/install';
import { TOUCH_TARGET_MIN } from '#theme/touchTarget';
import { lightTheme } from '#theme/themes';
import { kitTestIDs } from '#components/testIDs';
import { t } from '#i18n';
import { TOAST } from '#constants/animations';
import { _setToastDispatch, _setToastsShowing } from '#services/toastService';

/**
 * What the mounted provider registered with the toast service, which
 * `jest.setup.js` fakes: the path every toast takes in production.
 */
const presenter = (): ToastPresenter => {
  const [present] = jest.mocked(_setToastDispatch).mock.lastCall ?? [];
  if (!present) throw new Error('No ToastProvider has registered');
  return present;
};

/** Mounts the provider, then shows a toast through it. */
const showToast = (opts: ToastOptions) => {
  render(
    <ToastProvider>
      <Text>Trigger</Text>
    </ToastProvider>,
  );
  act(() => {
    presenter()(opts);
  });
};

/** The toast card of `type`; it stays mounted after it leaves. */
const card = (type: ToastType = 'success') =>
  screen.getByTestId(kitTestIDs.toast(type));

const NO_INSETS = { top: 0, bottom: 0, left: 0, right: 0 };

beforeEach(() => {
  jest.mocked(buzz).mockClear();
  jest.mocked(useSafeAreaInsets).mockReturnValue(NO_INSETS);
});

const usePanGestureMock = usePanGesture as unknown as jest.Mock;
const scheduleOnRNMock = scheduleOnRN as unknown as jest.Mock;

// Each render calls usePanGesture(config); the mock returns the config, so the
// latest result carries the gesture's props + callbacks (onUpdate/onDeactivate).
const getLatestPanGesture = () => {
  const results = usePanGestureMock.mock.results;
  return results[results.length - 1]!.value;
};

describe('ToastProvider', () => {
  it('lies over the page’s column, centred between the side insets', () => {
    jest.mocked(useSafeAreaInsets).mockReturnValue({ ...NO_INSETS, left: 48 });
    windowIs({ width: 848, height: 411 });
    showToast({ message: 'Saved', type: 'success' });

    expect(card()).toHaveStyle({ left: 128, right: 80 });
  });

  it('renders children', () => {
    render(
      <ToastProvider>
        <Text>Child Content</Text>
      </ToastProvider>,
    );
    expect(screen.getByText('Child Content')).toBeOnTheScreen();
  });

  it.each([
    ['success', 'notificationSuccess'],
    ['error', 'notificationError'],
    ['warning', 'notificationWarning'],
  ] as const)('pairs a %s toast with its haptic', (type, haptic) => {
    showToast({ message: 'Outcome', type });

    expect(buzz).toHaveBeenCalledTimes(1);
    expect(buzz).toHaveBeenCalledWith(haptic, expect.anything());
  });

  it('keeps an info toast silent', () => {
    showToast({ message: 'FYI', type: 'info' });

    expect(buzz).not.toHaveBeenCalled();
  });

  it('shows a toast fired through the registered dispatch', () => {
    showToast({ message: 'Hello' });
    expect(screen.getByText('Trigger')).toBeOnTheScreen();
    expect(screen.getByRole('alert', { name: 'Hello' })).toBeOnTheScreen();
  });

  it('displays toast message', () => {
    showToast({ message: 'Toast message' });
    expect(screen.getByTestId(kitTestIDs.toastMessage)).toHaveTextContent(
      'Toast message',
    );
  });

  it('displays toast with success type', () => {
    showToast({ message: 'Saved!', type: 'success' });
    expect(card('success')).toBeOnTheScreen();
  });

  it('displays toast with error type', () => {
    showToast({ message: 'Failed!', type: 'error' });
    expect(card('error')).toBeOnTheScreen();
  });

  it('renders toast with warning type without crashing', () => {
    showToast({ message: 'Warning!', type: 'warning' });
    expect(card('warning')).toBeOnTheScreen();
    expect(screen.getByText('Warning!')).toBeOnTheScreen();
  });

  it('renders action button when action is provided', () => {
    const onPress = jest.fn();
    showToast({
      message: 'Failed!',
      type: 'error',
      action: { label: 'Retry', onPress },
    });
    expect(screen.getByRole('button', { name: 'Retry' })).toBeOnTheScreen();
  });

  describe('detail', () => {
    it('renders the detail under the message, in the smaller role', () => {
      showToast({
        message: "Can't reach the server",
        detail: "Changes will sync when it's back",
        type: 'warning',
      });

      const alert = screen.getByRole('alert', {
        name: "Can't reach the server, Changes will sync when it's back",
      });
      const message = within(alert).getByText("Can't reach the server");
      const detail = within(alert).getByText(
        "Changes will sync when it's back",
      );
      expect(message).toHaveStyle(lightTheme.type.bodyStrong);
      expect(detail).toHaveStyle(lightTheme.type.caption);
      // Message first, the detail under it.
      expect(alert).toHaveTextContent(
        "Can't reach the serverChanges will sync when it's back",
      );
    });

    it('labels the card with the message and the detail', () => {
      showToast({
        message: "You're offline",
        detail: "2 changes will sync when you're back online",
        type: 'warning',
      });

      expect(
        screen.getByRole('alert', {
          name: "You're offline, 2 changes will sync when you're back online",
        }),
      ).toBeOnTheScreen();
    });

    it('leaves a toast without one as it was', () => {
      showToast({ message: 'Saved', type: 'success' });

      expect(screen.queryByTestId(kitTestIDs.toastDetail)).toBeNull();
      expect(screen.getByTestId(kitTestIDs.toastMessage)).toHaveTextContent(
        'Saved',
      );
      expect(screen.getByRole('alert', { name: 'Saved' })).toBeOnTheScreen();
    });
  });

  describe('swipe-to-dismiss gesture', () => {
    beforeEach(() => {
      usePanGestureMock.mockClear();
      scheduleOnRNMock.mockClear();
    });

    it('configures the pan gesture with a 10pt activation threshold', () => {
      showToast({ message: 'Hello' });
      const gesture = getLatestPanGesture();
      expect(gesture.minDistance).toBe(10);
    });

    it('dismisses on upward swipe past threshold', () => {
      showToast({ message: 'Hello' });
      const gesture = getLatestPanGesture();
      const onEnd = gesture.onDeactivate;

      onEnd({ translationY: -80, translationX: 0 });

      expect(scheduleOnRNMock).toHaveBeenCalledTimes(1);
      expect(typeof scheduleOnRNMock.mock.calls[0][0]).toBe('function');
    });

    it('dismisses on horizontal swipe past threshold', () => {
      showToast({ message: 'Hello' });
      const gesture = getLatestPanGesture();
      const onEnd = gesture.onDeactivate;

      onEnd({ translationY: 0, translationX: 80 });

      expect(scheduleOnRNMock).toHaveBeenCalledTimes(1);
    });

    it('does not dismiss on small swipe below threshold', () => {
      showToast({ message: 'Hello' });
      const gesture = getLatestPanGesture();
      const onEnd = gesture.onDeactivate;

      onEnd({ translationY: -20, translationX: 10 });

      expect(scheduleOnRNMock).not.toHaveBeenCalled();
    });

    it('does not dismiss on downward swipe (top-positioned toast)', () => {
      showToast({ message: 'Hello' });
      const gesture = getLatestPanGesture();
      const onEnd = gesture.onDeactivate;

      onEnd({ translationY: 100, translationX: 0 });

      expect(scheduleOnRNMock).not.toHaveBeenCalled();
    });
  });

  describe('auto-dismiss timing', () => {
    const withSpringMock = withSpring as unknown as jest.Mock;
    const passThrough = (toValue: unknown) => toValue;

    beforeEach(() => {
      jest.useFakeTimers();
      scheduleOnRNMock.mockImplementation(
        (
          fn: ((...args: unknown[]) => unknown) | undefined,
          ...args: unknown[]
        ) => fn?.(...args),
      );
      // The shared mock drops the completion callback, so the dismissal chain
      // would stall at the spring and `current` would never clear.
      withSpringMock.mockImplementation((toValue, _config, callback) => {
        if (typeof callback === 'function') callback(true);
        return toValue;
      });
    });

    afterEach(() => {
      jest.useRealTimers();
      withSpringMock.mockImplementation(passThrough);
    });

    /** Live just before its hold ends, gone just after. */
    const expectHeldFor = (ms: number) => {
      act(() => {
        jest.advanceTimersByTime(ms - 50);
      });
      expect(card()).toHaveProp('pointerEvents', 'auto');

      act(() => {
        jest.advanceTimersByTime(100);
      });
      expect(card()).toHaveProp('pointerEvents', 'none');
    };

    it('holds a toast for the time it takes to read', () => {
      const toast: ToastOptions = { message: 'Saved', type: 'success' };
      showToast(toast);

      expectHeldFor(toastHoldMs(toast));
    });

    it('holds a sentence longer than a confirmation', () => {
      const toast: ToastOptions = {
        message:
          'You were removed from this home. Ask its owner or an admin to invite you back.',
        type: 'success',
      };
      expect(toastHoldMs(toast)).toBeGreaterThan(
        toastHoldMs({ message: 'Saved' }) + 3000,
      );
      showToast(toast);

      expectHeldFor(toastHoldMs(toast));
    });

    it('holds a toast with an action long enough to reach it', () => {
      const toast: ToastOptions = {
        message: 'Saved',
        type: 'success',
        action: { label: 'Undo', onPress: jest.fn() },
      };
      expect(toastHoldMs(toast)).toBeGreaterThan(
        toastHoldMs({ message: 'Saved Undo' }),
      );
      showToast(toast);

      expectHeldFor(toastHoldMs(toast));
    });

    it('caps the hold of a long message', () => {
      const words = toastHoldMs({ message: 'word '.repeat(60) });
      expect(toastHoldMs({ message: 'word '.repeat(120) })).toBe(words);
    });

    it("holds a toast for the person's accessibility timeout", () => {
      const timeout = jest
        .spyOn(requirePlatform('screenReader'), 'recommendedTimeout')
        .mockImplementation((_ms, listener) => {
          listener(30_000);
          return () => {};
        });
      try {
        showToast({
          message: 'Item removed',
          type: 'success',
          action: { label: 'Undo', onPress: jest.fn() },
        });

        expectHeldFor(30_000);
      } finally {
        timeout.mockRestore();
      }
    });

    describe('under a screen reader', () => {
      const closeButton = () =>
        screen.queryByRole('button', { name: t('labels.close') });
      const withReader = async (run: () => Promise<void> | void) => {
        const reader = jest
          .spyOn(requirePlatform('screenReader'), 'subscribe')
          .mockImplementation(listener => {
            listener(true);
            return () => {};
          });
        try {
          await run();
        } finally {
          reader.mockRestore();
        }
      };
      const user = () =>
        userEvent.setup({ advanceTimers: jest.advanceTimersByTime });

      it('keeps a toast with an action until the person closes it', async () => {
        await withReader(async () => {
          showToast({
            message: 'Item removed',
            type: 'success',
            action: { label: 'Undo', onPress: jest.fn() },
          });

          act(() => {
            jest.advanceTimersByTime(60_000);
          });
          expect(card()).toHaveProp('pointerEvents', 'auto');

          await user().press(closeButton()!);
          expect(card()).toHaveProp('pointerEvents', 'none');
        });
      });

      it('takes a close at the platform floor around its glyph', async () => {
        await withReader(() => {
          showToast({
            message: 'Item removed',
            type: 'success',
            action: { label: 'Undo', onPress: jest.fn() },
          });

          expect(closeButton()).toHaveStyle({
            minWidth: TOUCH_TARGET_MIN,
            minHeight: TOUCH_TARGET_MIN,
          });
        });
      });

      it('lets its action dismiss it', async () => {
        await withReader(async () => {
          const onPress = jest.fn();
          showToast({
            message: 'Item removed',
            type: 'success',
            action: { label: 'Undo', onPress },
          });

          await user().press(screen.getByRole('button', { name: 'Undo' }));

          expect(onPress).toHaveBeenCalledTimes(1);
          expect(card()).toHaveProp('pointerEvents', 'none');
        });
      });

      it('still lets a toast with no action leave on its own', async () => {
        await withReader(() => {
          const toast: ToastOptions = { message: 'Saved', type: 'success' };
          showToast(toast);

          expect(closeButton()).toBeNull();
          expectHeldFor(toastHoldMs(toast));
        });
      });
    });

    it('offers no close control with no screen reader on', () => {
      showToast({
        message: 'Item removed',
        type: 'success',
        action: { label: 'Undo', onPress: jest.fn() },
      });

      expect(
        screen.queryByRole('button', { name: t('labels.close') }),
      ).toBeNull();
    });
  });

  describe('replacement', () => {
    const withSpringMock = withSpring as unknown as jest.Mock;
    const passThrough = (toValue: unknown) => toValue;

    beforeEach(() => {
      jest.useFakeTimers();
      scheduleOnRNMock.mockImplementation(
        (
          fn: ((...args: unknown[]) => unknown) | undefined,
          ...args: unknown[]
        ) => fn?.(...args),
      );
      withSpringMock.mockImplementation((toValue, _config, callback) => {
        if (typeof callback === 'function') callback(true);
        return toValue;
      });
    });

    afterEach(() => {
      jest.useRealTimers();
      withSpringMock.mockImplementation(passThrough);
    });

    const mountProvider = (): ToastPresenter => {
      render(<ToastProvider />);
      return opts => {
        act(() => {
          presenter()(opts);
        });
      };
    };

    // One act per step: the queue pops from an effect scheduled after the
    // dismissal commits, which a single long advance would never reach.
    const advance = (ms: number) =>
      act(() => {
        jest.advanceTimersByTime(ms);
      });
    const undo = (onPress = jest.fn()) => ({ label: 'Undo', onPress });
    // The longest toast these cases show.
    const outlastHold = () =>
      advance(toastHoldMs({ message: 'Removed A', action: undo() }) + 50);
    const outlastQueueDelay = () => advance(TOAST.QUEUE_DELAY + 50);

    it('replaces a displayed toast carrying an action with a newer one of its type', () => {
      const show = mountProvider();
      show({ message: 'Removed A', type: 'success', action: undo() });
      show({ message: 'Removed B', type: 'success', action: undo() });

      expect(screen.getByText('Removed B')).toBeOnTheScreen();
      expect(screen.queryByText('Removed A')).toBeNull();
    });

    it('never brings a replaced toast back', () => {
      const show = mountProvider();
      show({ message: 'Removed A', type: 'success', action: undo() });
      show({ message: 'Removed B', type: 'success', action: undo() });

      outlastHold();
      outlastQueueDelay();

      expect(screen.queryByText('Removed A')).toBeNull();
      expect(card('success')).toHaveProp('pointerEvents', 'none');
    });

    it('drops a queued toast of the same type', () => {
      const show = mountProvider();
      show({ message: 'Failed', type: 'error' });
      show({ message: 'Removed A', type: 'success', action: undo() });
      show({ message: 'Removed B', type: 'success', action: undo() });

      outlastHold();
      outlastQueueDelay();
      expect(screen.getByText('Removed B')).toBeOnTheScreen();

      outlastHold();
      outlastQueueDelay();
      expect(screen.queryByText('Removed A')).toBeNull();
      expect(card('success')).toHaveProp('pointerEvents', 'none');
    });

    // What a request that would interrupt (the App Store rating) waits on.
    it('tells the toast service a toast is up until the last queued one has gone', () => {
      const showing = jest.mocked(_setToastsShowing);
      const show = mountProvider();
      expect(showing).toHaveBeenLastCalledWith(false);

      show({ message: 'Removed A', type: 'success', action: undo() });
      show({ message: 'Could not remove', type: 'error' });
      expect(showing).toHaveBeenLastCalledWith(true);

      outlastHold();
      outlastQueueDelay();
      expect(screen.getByText('Could not remove')).toBeOnTheScreen();
      expect(showing).toHaveBeenLastCalledWith(true);

      advance(toastHoldMs({ message: 'Could not remove' }) + 50);
      expect(showing).toHaveBeenLastCalledWith(false);
    });

    it('queues a toast of another type behind the displayed one', () => {
      const show = mountProvider();
      show({ message: 'Removed A', type: 'success', action: undo() });
      show({ message: 'Could not remove', type: 'error' });

      expect(card('success')).toHaveProp('pointerEvents', 'auto');
      expect(screen.queryByText('Could not remove')).toBeNull();

      outlastHold();
      outlastQueueDelay();
      expect(screen.getByText('Could not remove')).toBeOnTheScreen();
      expect(card('error')).toHaveProp('pointerEvents', 'auto');
    });

    it("runs the replacement's action, not the replaced toast's", async () => {
      const first = jest.fn();
      const second = jest.fn();
      const show = mountProvider();
      show({ message: 'Removed A', type: 'success', action: undo(first) });
      show({ message: 'Removed B', type: 'success', action: undo(second) });

      await userEvent
        .setup({ advanceTimers: jest.advanceTimersByTime })
        .press(screen.getByRole('button', { name: 'Undo' }));

      expect(second).toHaveBeenCalledTimes(1);
      expect(first).not.toHaveBeenCalled();
    });
  });

  describe('dismissal', () => {
    const withSpringMock = withSpring as unknown as jest.Mock;
    const passThrough = (toValue: unknown) => toValue;
    const invokeImmediately = (
      fn: ((...args: unknown[]) => unknown) | undefined,
      ...args: unknown[]
    ) => fn?.(...args);

    const swipeAway = () =>
      act(() => {
        getLatestPanGesture().onDeactivate({
          translationY: -80,
          translationX: 0,
        });
      });

    beforeEach(() => {
      usePanGestureMock.mockClear();
      scheduleOnRNMock.mockClear();
      // The shared mock drops the completion callback, so the dismissal chain
      // would stall at the spring. Settle it like the withTiming mock does.
      withSpringMock.mockImplementation((toValue, _config, callback) => {
        if (typeof callback === 'function') callback(true);
        return toValue;
      });
    });

    afterEach(() => {
      withSpringMock.mockImplementation(passThrough);
      scheduleOnRNMock.mockImplementation(invokeImmediately);
    });

    it('keeps the message and type rendered after dismissal completes', () => {
      showToast({ message: 'Saved!', type: 'success' });

      swipeAway();

      // The container never unmounts — it only animates away. Clearing its
      // content here would drop the success variant and expose the base
      // style, which is a near-white box in the dark theme.
      expect(screen.getByText('Saved!')).toBeOnTheScreen();
      expect(card('success')).toBeOnTheScreen();
      expect(screen.queryByTestId(kitTestIDs.toast('default'))).toBeNull();
    });

    it('ignores a dismissal that lands after a newer toast took over', () => {
      showToast({ message: 'First', type: 'success' });

      // Capture each hop instead of running it, so the second toast can slot
      // into the gap between the spring settling and its callback reaching JS.
      scheduleOnRNMock.mockImplementation(() => {});
      swipeAway();

      const [animateDismiss, dismissedGeneration] =
        scheduleOnRNMock.mock.calls[0];
      act(() => {
        animateDismiss(dismissedGeneration);
      });
      const [onDismissComplete, completedGeneration] =
        scheduleOnRNMock.mock.calls[1];

      act(() => {
        presenter()({ message: 'Second', type: 'success' });
      });
      act(() => {
        onDismissComplete(completedGeneration);
      });

      expect(screen.getByText('Second')).toBeOnTheScreen();
      // Clearing here would cancel the second toast's own auto-dismiss timer
      // via the enter effect's cleanup, stranding it on screen. `pointerEvents`
      // tracks whether a toast is still live.
      expect(card('success')).toHaveProp('pointerEvents', 'auto');
    });
  });

  describe('accessibility', () => {
    it('marks the toast as a polite live region for Android', () => {
      showToast({ message: 'Saved', type: 'success' });

      const alert = screen.getByRole('alert', { name: 'Saved' });
      expect(alert).toHaveProp('accessibilityLiveRegion', 'polite');
    });

    // Inside an accessible card, VoiceOver never reaches the action.
    it('keeps its action a button of its own, outside the message', async () => {
      const onPress = jest.fn();
      showToast({
        message: 'Item removed',
        type: 'success',
        action: { label: 'Undo', onPress },
      });

      const message = screen.getByRole('alert', { name: 'Item removed' });
      const action = screen.getByRole('button', { name: 'Undo' });
      expect(card('success')).not.toHaveProp('accessible', true);
      expect(message).not.toContainElement(action);

      await userEvent.setup().press(action);
      expect(onPress).toHaveBeenCalledTimes(1);
    });

    it("takes its action's touch at the platform floor", () => {
      showToast({
        message: 'Item removed',
        type: 'success',
        action: { label: 'Undo', onPress: jest.fn() },
      });
      expect(screen.getByRole('button', { name: 'Undo' })).toHaveStyle({
        minWidth: TOUCH_TARGET_MIN,
        minHeight: TOUCH_TARGET_MIN,
      });
    });

    it('announces on iOS, which has no live region', () => {
      const announce = jest
        .spyOn(AccessibilityInfo, 'announceForAccessibility')
        .mockImplementation(() => {});
      const platform = Platform.OS;
      Object.defineProperty(Platform, 'OS', {
        value: 'ios',
        configurable: true,
      });

      try {
        showToast({ message: 'Back online', type: 'success' });
        expect(announce).toHaveBeenCalledWith('Back online');
      } finally {
        Object.defineProperty(Platform, 'OS', {
          value: platform,
          configurable: true,
        });
        announce.mockRestore();
      }
    });

    it('announces the detail with the message on iOS', () => {
      const announce = jest
        .spyOn(AccessibilityInfo, 'announceForAccessibility')
        .mockImplementation(() => {});
      const platform = Platform.OS;
      Object.defineProperty(Platform, 'OS', {
        value: 'ios',
        configurable: true,
      });

      try {
        showToast({
          message: "You're offline",
          detail: "Changes will sync when you're back online",
          type: 'warning',
        });
        expect(announce).toHaveBeenCalledWith(
          "You're offline, Changes will sync when you're back online",
        );
        expect(announce).not.toHaveBeenCalledWith("You're offline");
      } finally {
        Object.defineProperty(Platform, 'OS', {
          value: platform,
          configurable: true,
        });
        announce.mockRestore();
      }
    });

    it('does not announce on Android, where the live region already reads', () => {
      const announce = jest
        .spyOn(AccessibilityInfo, 'announceForAccessibility')
        .mockImplementation(() => {});
      const platform = Platform.OS;
      Object.defineProperty(Platform, 'OS', {
        value: 'android',
        configurable: true,
      });

      try {
        showToast({ message: 'Saved', type: 'success' });
        expect(announce).not.toHaveBeenCalled();
      } finally {
        Object.defineProperty(Platform, 'OS', {
          value: platform,
          configurable: true,
        });
        announce.mockRestore();
      }
    });
  });
});
