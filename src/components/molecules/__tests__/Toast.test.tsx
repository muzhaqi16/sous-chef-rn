import React, { useEffect, useRef } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';
import { usePanGesture } from 'react-native-gesture-handler';
import { withSpring } from 'react-native-reanimated';
import { Text } from '#components/atoms/Text';
import { scheduleOnRN } from 'react-native-worklets';
import { ToastProvider } from '../Toast';
import type {
  ToastOptions,
  ToastPresenter,
  ToastType,
} from '#platform/presenters';
import { toastHoldMs } from '#platform/presenters';
import { requirePlatform } from '#platform/install';
import { TOUCH_TARGET_MIN } from '#theme/touchTarget';
import { t } from '#i18n';
import { TOAST } from '#constants/animations';
import { HapticService } from '#services/haptic/HapticService';
import { _setToastsShowing } from '#services/toastService';

// `_setToastDispatch` is the ONLY way into the provider, so the mock captures
// what it registers rather than discarding it; the helpers below fire through
// that, the same path `toastService` takes in production. A child's effects run
// BEFORE its parent's, so a helper firing on mount fires before the provider has
// registered — those toasts queue here and the registration drains them, which
// is what the real `toastService` does with a pre-mount toast (minus the drop).
let registered: ToastPresenter | null = null;
const pending: ToastOptions[] = [];
const dispatchToast: ToastPresenter = opts => {
  if (registered) registered(opts);
  else pending.push(opts);
};
jest.mock('#services/toastService', () => ({
  _setToastDispatch: jest.fn((fn: ToastPresenter) => {
    registered = fn;
    while (pending.length) fn(pending.shift() as ToastOptions);
  }),
  _setToastsShowing: jest.fn(),
  toastService: {
    success: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
  },
}));

// Each test mounts its own provider; without this the dispatch still points at
// the previous test's unmounted one.
beforeEach(() => {
  registered = null;
  pending.length = 0;
});

const usePanGestureMock = usePanGesture as unknown as jest.Mock;
const scheduleOnRNMock = scheduleOnRN as unknown as jest.Mock;

// Each render calls usePanGesture(config); the mock returns the config, so the
// latest result carries the gesture's props + callbacks (onUpdate/onDeactivate).
const getLatestPanGesture = () => {
  const results = usePanGestureMock.mock.results;
  return results[results.length - 1]!.value;
};

// Helper component that triggers a toast once on mount
const ToastTrigger: React.FC<{
  message: string;
  detail?: string;
  type?: ToastType;
  action?: { label: string; onPress: () => void };
}> = ({ message, detail, type, action }) => {
  const triggered = useRef(false);
  useEffect(() => {
    if (!triggered.current) {
      triggered.current = true;
      dispatchToast({ message, detail, type, action });
    }
  }, [message, detail, type, action]);
  return <Text>Trigger</Text>;
};

// Hands the registered dispatch back out so a test can fire toasts on demand.
const ToastCapture: React.FC<{ onReady: (show: ToastPresenter) => void }> = ({
  onReady,
}) => {
  useEffect(() => {
    onReady(dispatchToast);
  }, [onReady]);
  return null;
};

describe('ToastProvider', () => {
  it('renders children', () => {
    render(
      <ToastProvider>
        <Text>Child Content</Text>
      </ToastProvider>,
    );
    expect(screen.getByText('Child Content')).toBeTruthy();
  });

  it.each([
    ['success', 'success'],
    ['error', 'error'],
    ['warning', 'warning'],
  ] as const)('pairs a %s toast with its haptic', (type, haptic) => {
    const fired = jest.spyOn(HapticService, haptic).mockImplementation();
    render(
      <ToastProvider>
        <ToastTrigger message="Outcome" type={type} />
      </ToastProvider>,
    );

    expect(fired).toHaveBeenCalledTimes(1);
    fired.mockRestore();
  });

  it('keeps an info toast silent', () => {
    const haptics = (['success', 'error', 'warning'] as const).map(type =>
      jest.spyOn(HapticService, type).mockImplementation(),
    );
    render(
      <ToastProvider>
        <ToastTrigger message="FYI" type="info" />
      </ToastProvider>,
    );

    for (const haptic of haptics) {
      expect(haptic).not.toHaveBeenCalled();
      haptic.mockRestore();
    }
  });

  it('shows a toast fired through the registered dispatch', () => {
    render(
      <ToastProvider>
        <ToastTrigger message="Hello" />
      </ToastProvider>,
    );
    expect(screen.getByText('Trigger')).toBeTruthy();
  });

  it('displays toast message', () => {
    render(
      <ToastProvider>
        <ToastTrigger message="Toast message" />
      </ToastProvider>,
    );
    expect(screen.getByTestId('toast-message')).toBeTruthy();
    expect(screen.getByText('Toast message')).toBeTruthy();
  });

  it('displays toast with success type', () => {
    render(
      <ToastProvider>
        <ToastTrigger message="Saved!" type="success" />
      </ToastProvider>,
    );
    expect(screen.getByTestId('toast-success')).toBeTruthy();
  });

  it('displays toast with error type', () => {
    render(
      <ToastProvider>
        <ToastTrigger message="Failed!" type="error" />
      </ToastProvider>,
    );
    expect(screen.getByTestId('toast-error')).toBeTruthy();
  });

  it('renders toast with warning type without crashing', () => {
    render(
      <ToastProvider>
        <ToastTrigger message="Warning!" type="warning" />
      </ToastProvider>,
    );
    expect(screen.getByTestId('toast-warning')).toBeTruthy();
    expect(screen.getByText('Warning!')).toBeTruthy();
  });

  it('renders action button when action is provided', () => {
    const onPress = jest.fn();
    render(
      <ToastProvider>
        <ToastTrigger
          message="Failed!"
          type="error"
          action={{ label: 'Retry', onPress }}
        />
      </ToastProvider>,
    );
    expect(screen.getByText('Retry')).toBeTruthy();
  });

  describe('detail', () => {
    it('renders the detail under the message, in the smaller role', () => {
      render(
        <ToastProvider>
          <ToastTrigger
            message="Can't reach the server"
            detail="Changes will sync when it's back"
            type="warning"
          />
        </ToastProvider>,
      );

      const message = screen.getByTestId('toast-message');
      const detail = screen.getByTestId('toast-detail');
      expect(message).toHaveTextContent("Can't reach the server");
      expect(detail).toHaveTextContent("Changes will sync when it's back");
      const texts = screen.UNSAFE_getAllByType(Text);
      const [title, body] = ['toast-message', 'toast-detail'].map(id =>
        texts.find(text => text.props.testID === id),
      );
      expect(title?.props.role).toBe('bodyStrong');
      expect(body?.props.role).toBe('caption');
      // One column, message first: the detail sits under it, left-aligned.
      expect(body?.parent).toBe(title?.parent);
      expect(texts.indexOf(title!)).toBeLessThan(texts.indexOf(body!));
    });

    it('labels the card with the message and the detail', () => {
      render(
        <ToastProvider>
          <ToastTrigger
            message="You're offline"
            detail="2 changes will sync when you're back online"
            type="warning"
          />
        </ToastProvider>,
      );

      expect(
        screen.getByRole('alert', {
          name: "You're offline, 2 changes will sync when you're back online",
        }),
      ).toBeOnTheScreen();
    });

    it('leaves a toast without one as it was', () => {
      render(
        <ToastProvider>
          <ToastTrigger message="Saved" type="success" />
        </ToastProvider>,
      );

      expect(screen.queryByTestId('toast-detail')).toBeNull();
      expect(screen.getByTestId('toast-message')).toHaveTextContent('Saved');
      expect(screen.getByRole('alert', { name: 'Saved' })).toBeOnTheScreen();
    });
  });

  describe('swipe-to-dismiss gesture', () => {
    beforeEach(() => {
      usePanGestureMock.mockClear();
      scheduleOnRNMock.mockClear();
    });

    it('configures the pan gesture with a 10pt activation threshold', () => {
      render(
        <ToastProvider>
          <ToastTrigger message="Hello" />
        </ToastProvider>,
      );
      const gesture = getLatestPanGesture();
      expect(gesture.minDistance).toBe(10);
    });

    it('dismisses on upward swipe past threshold', () => {
      render(
        <ToastProvider>
          <ToastTrigger message="Hello" />
        </ToastProvider>,
      );
      const gesture = getLatestPanGesture();
      const onEnd = gesture.onDeactivate;

      onEnd({ translationY: -80, translationX: 0 });

      expect(scheduleOnRNMock).toHaveBeenCalledTimes(1);
      expect(typeof scheduleOnRNMock.mock.calls[0][0]).toBe('function');
    });

    it('dismisses on horizontal swipe past threshold', () => {
      render(
        <ToastProvider>
          <ToastTrigger message="Hello" />
        </ToastProvider>,
      );
      const gesture = getLatestPanGesture();
      const onEnd = gesture.onDeactivate;

      onEnd({ translationY: 0, translationX: 80 });

      expect(scheduleOnRNMock).toHaveBeenCalledTimes(1);
    });

    it('does not dismiss on small swipe below threshold', () => {
      render(
        <ToastProvider>
          <ToastTrigger message="Hello" />
        </ToastProvider>,
      );
      const gesture = getLatestPanGesture();
      const onEnd = gesture.onDeactivate;

      onEnd({ translationY: -20, translationX: 10 });

      expect(scheduleOnRNMock).not.toHaveBeenCalled();
    });

    it('does not dismiss on downward swipe (top-positioned toast)', () => {
      render(
        <ToastProvider>
          <ToastTrigger message="Hello" />
        </ToastProvider>,
      );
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

    /** `pointerEvents` tracks whether a toast is still the live one. */
    const isLive = () =>
      screen.getByTestId('toast-success').props.pointerEvents === 'auto';

    const showToastNow = (opts: Parameters<ToastPresenter>[0]) => {
      let show: ToastPresenter | undefined;
      render(
        <ToastProvider>
          <ToastCapture
            onReady={fn => {
              show = fn;
            }}
          />
        </ToastProvider>,
      );
      act(() => {
        show?.(opts);
      });
    };

    /** Live just before its hold ends, gone just after. */
    const expectHeldFor = (ms: number) => {
      act(() => {
        jest.advanceTimersByTime(ms - 50);
      });
      expect(isLive()).toBe(true);

      act(() => {
        jest.advanceTimersByTime(100);
      });
      expect(isLive()).toBe(false);
    };

    it('holds a toast for the time it takes to read', () => {
      const toast: ToastOptions = { message: 'Saved', type: 'success' };
      showToastNow(toast);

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
      showToastNow(toast);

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
      showToastNow(toast);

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
        showToastNow({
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
      const withReader = (run: () => void) => {
        const reader = jest
          .spyOn(requirePlatform('screenReader'), 'subscribe')
          .mockImplementation(listener => {
            listener(true);
            return () => {};
          });
        try {
          run();
        } finally {
          reader.mockRestore();
        }
      };

      it('keeps a toast with an action until the person closes it', () => {
        withReader(() => {
          showToastNow({
            message: 'Item removed',
            type: 'success',
            action: { label: 'Undo', onPress: jest.fn() },
          });

          act(() => {
            jest.advanceTimersByTime(60_000);
          });
          expect(isLive()).toBe(true);

          fireEvent.press(closeButton()!);
          expect(isLive()).toBe(false);
        });
      });

      it('takes a close at the platform floor around its glyph', () => {
        withReader(() => {
          showToastNow({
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

      it('lets its action dismiss it', () => {
        withReader(() => {
          const onPress = jest.fn();
          showToastNow({
            message: 'Item removed',
            type: 'success',
            action: { label: 'Undo', onPress },
          });

          fireEvent.press(screen.getByRole('button', { name: 'Undo' }));

          expect(onPress).toHaveBeenCalledTimes(1);
          expect(isLive()).toBe(false);
        });
      });

      it('still lets a toast with no action leave on its own', () => {
        withReader(() => {
          const toast: ToastOptions = { message: 'Saved', type: 'success' };
          showToastNow(toast);

          expect(closeButton()).toBeNull();
          expectHeldFor(toastHoldMs(toast));
        });
      });
    });

    it('offers no close control with no screen reader on', () => {
      showToastNow({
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
      let show: ToastPresenter | undefined;
      render(
        <ToastProvider>
          <ToastCapture
            onReady={fn => {
              show = fn;
            }}
          />
        </ToastProvider>,
      );
      return opts => {
        act(() => {
          show?.(opts);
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

    const isLive = (type: ToastType) =>
      screen.getByTestId(`toast-${type}`).props.pointerEvents === 'auto';

    it('replaces a displayed toast carrying an action with a newer one of its type', () => {
      const show = mountProvider();
      show({ message: 'Removed A', type: 'success', action: undo() });
      show({ message: 'Removed B', type: 'success', action: undo() });

      expect(screen.getByText('Removed B')).toBeTruthy();
      expect(screen.queryByText('Removed A')).toBeNull();
    });

    it('never brings a replaced toast back', () => {
      const show = mountProvider();
      show({ message: 'Removed A', type: 'success', action: undo() });
      show({ message: 'Removed B', type: 'success', action: undo() });

      outlastHold();
      outlastQueueDelay();

      expect(screen.queryByText('Removed A')).toBeNull();
      expect(isLive('success')).toBe(false);
    });

    it('drops a queued toast of the same type', () => {
      const show = mountProvider();
      show({ message: 'Failed', type: 'error' });
      show({ message: 'Removed A', type: 'success', action: undo() });
      show({ message: 'Removed B', type: 'success', action: undo() });

      outlastHold();
      outlastQueueDelay();
      expect(screen.getByText('Removed B')).toBeTruthy();

      outlastHold();
      outlastQueueDelay();
      expect(screen.queryByText('Removed A')).toBeNull();
      expect(isLive('success')).toBe(false);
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
      expect(screen.getByText('Could not remove')).toBeTruthy();
      expect(showing).toHaveBeenLastCalledWith(true);

      advance(toastHoldMs({ message: 'Could not remove' }) + 50);
      expect(showing).toHaveBeenLastCalledWith(false);
    });

    it('queues a toast of another type behind the displayed one', () => {
      const show = mountProvider();
      show({ message: 'Removed A', type: 'success', action: undo() });
      show({ message: 'Could not remove', type: 'error' });

      expect(isLive('success')).toBe(true);
      expect(screen.queryByText('Could not remove')).toBeNull();

      outlastHold();
      outlastQueueDelay();
      expect(screen.getByText('Could not remove')).toBeTruthy();
      expect(isLive('error')).toBe(true);
    });

    it("runs the replacement's action, not the replaced toast's", () => {
      const first = jest.fn();
      const second = jest.fn();
      const show = mountProvider();
      show({ message: 'Removed A', type: 'success', action: undo(first) });
      show({ message: 'Removed B', type: 'success', action: undo(second) });

      fireEvent.press(screen.getByText('Undo'));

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
      render(
        <ToastProvider>
          <ToastTrigger message="Saved!" type="success" />
        </ToastProvider>,
      );

      swipeAway();

      // The container never unmounts — it only animates away. Clearing its
      // content here would drop the success variant and expose the base
      // style, which is a near-white box in the dark theme.
      expect(screen.getByText('Saved!')).toBeTruthy();
      expect(screen.getByTestId('toast-success')).toBeTruthy();
      expect(screen.queryByTestId('toast-default')).toBeNull();
    });

    it('ignores a dismissal that lands after a newer toast took over', () => {
      let show: ToastPresenter | undefined;
      render(
        <ToastProvider>
          <ToastCapture
            onReady={fn => {
              show = fn;
            }}
          />
        </ToastProvider>,
      );
      act(() => {
        show?.({ message: 'First', type: 'success' });
      });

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
        show?.({ message: 'Second', type: 'success' });
      });
      act(() => {
        onDismissComplete(completedGeneration);
      });

      expect(screen.getByText('Second')).toBeTruthy();
      // Clearing here would cancel the second toast's own auto-dismiss timer
      // via the enter effect's cleanup, stranding it on screen. `pointerEvents`
      // tracks whether a toast is still live.
      expect(screen.getByTestId('toast-success').props.pointerEvents).toBe(
        'auto',
      );
    });
  });

  describe('accessibility', () => {
    it('marks the toast as a polite live region for Android', () => {
      render(
        <ToastProvider>
          <ToastTrigger message="Saved" type="success" />
        </ToastProvider>,
      );

      const alert = screen.getByRole('alert', { name: 'Saved' });
      expect(alert.props.accessibilityLiveRegion).toBe('polite');
    });

    // Inside an accessible card, VoiceOver never reaches the action.
    it('keeps its action a button of its own, outside the message', () => {
      const onPress = jest.fn();
      render(
        <ToastProvider>
          <ToastTrigger
            message="Item removed"
            type="success"
            action={{ label: 'Undo', onPress }}
          />
        </ToastProvider>,
      );

      const card = screen.getByTestId('toast-success');
      const message = screen.getByRole('alert', { name: 'Item removed' });
      const action = screen.getByRole('button', { name: 'Undo' });
      expect(card.props.accessible).not.toBe(true);
      expect(message).not.toContainElement(action);

      fireEvent.press(action);
      expect(onPress).toHaveBeenCalledTimes(1);
    });

    it("takes its action's touch at the platform floor", () => {
      render(
        <ToastProvider>
          <ToastTrigger
            message="Item removed"
            type="success"
            action={{ label: 'Undo', onPress: jest.fn() }}
          />
        </ToastProvider>,
      );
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
        render(
          <ToastProvider>
            <ToastTrigger message="Back online" type="success" />
          </ToastProvider>,
        );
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
        render(
          <ToastProvider>
            <ToastTrigger
              message="You're offline"
              detail="Changes will sync when you're back online"
              type="warning"
            />
          </ToastProvider>,
        );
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
        render(
          <ToastProvider>
            <ToastTrigger message="Saved" type="success" />
          </ToastProvider>,
        );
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
