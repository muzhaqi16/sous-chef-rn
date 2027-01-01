import type { ReactNode } from 'react';
import React, { type Ref, useState, useEffect } from 'react';
import {
  AccessibilityInfo,
  Platform,
  View,
  type ViewProps,
} from 'react-native';

import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { usePanGesture, GestureDetector } from 'react-native-gesture-handler';
import { Pressable } from '#components/atoms/themedComponents';
import { scheduleOnRN } from 'react-native-worklets';
import { StyleSheet, withUnistyles } from 'react-native-unistyles';
import { useAnimatedTheme } from '#hooks/ui/useAnimatedTheme';
import { usePageColumn } from '#hooks/ui/usePageColumn';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@react-native-vector-icons/ionicons';
import { _setToastDispatch, _setToastsShowing } from '#services/toastService';
import { HapticService } from '#services/haptic/HapticService';
import { TOAST } from '#constants/animations';
import { Text } from '#components/atoms/Text';
import { motion } from '#theme/motion';
import { kitTestIDs } from '#components/testIDs';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';
import { requirePlatform } from '#platform/install';
import { useTranslation } from '#i18n';
import {
  toastAwaitsPerson,
  toastHoldMs,
  type ToastOptions,
  type ToastPresenter,
  type ToastType,
} from '#platform/presenters';

// Every toast of an outcome type carries its haptic, so no caller fires its
// own beside it. `info` is neutral and deliberately silent.
const TOAST_HAPTICS: Partial<Record<ToastType, () => void>> = {
  success: () => HapticService.success(),
  error: () => HapticService.error(),
  warning: () => HapticService.warning(),
};

// Ionicons' own names: the toast draws the font directly, so the app glyphs
// `Icon` adds are not available here.
type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

const TOAST_ICONS: Partial<Record<ToastType, IoniconName>> = {
  success: 'checkmark-circle',
  error: 'close-circle',
  warning: 'alert-circle-outline',
  info: 'information-circle-outline',
};

const ThemedToastIcon = withUnistyles(Ionicons);

/** A glyph in the card's foreground colour. */
const ToastIcon: React.FC<{ name: IoniconName; type: ToastType }> = ({
  name,
  type,
}) => (
  <ThemedToastIcon
    name={name}
    uniProps={t => ({
      size: t.sizes.icon.sm,
      color:
        type !== 'default' && type in t.colors.alertBanner
          ? t.colors.alertBanner[type].text
          : t.colors.textInverse,
    })}
  />
);

type ToastQueueState = {
  current: ToastOptions | null;
  queue: ToastOptions[];
  // Bumped when a toast becomes current; a dismissal carries the generation it
  // started on so it can only clear that toast.
  generation: number;
};

type DismissTargets = {
  translateY: SharedValue<number>;
  translateX: SharedValue<number>;
  opacity: SharedValue<number>;
};

/**
 * Module scope for a constant identity: the entry effect arms the auto-dismiss
 * timer with it, and a per-render function would re-arm it every render so the
 * toast never left. Idempotent, safe to call mid-animation.
 */
const animateDismiss = (
  targets: DismissTargets,
  dismissedGeneration: number,
  setQueue: React.Dispatch<React.SetStateAction<ToastQueueState>>,
) => {
  const { translateY, translateX, opacity } = targets;
  // The spring's completion hops to the JS thread a frame later; a toast that
  // arrived in that gap is on screen already, so the generation guard is what
  // keeps this from blanking it mid-display.
  const onDismissComplete = () => {
    setQueue(prev =>
      prev.generation === dismissedGeneration
        ? { ...prev, current: null }
        : prev,
    );
  };
  translateY.set(
    withSpring(TOAST.OFFSCREEN_Y, motion.spring.TOAST_DISMISS, finished => {
      if (finished) {
        translateX.set(0);
        scheduleOnRN(onDismissComplete);
      }
    }),
  );
  opacity.set(withTiming(0, { duration: motion.timing.STANDARD }));
};

const sameType = (a: ToastOptions, b: ToastOptions) =>
  (a.type ?? 'default') === (b.type ?? 'default');

/** Both are state announcements, so the newer one obsoletes the older. */
const supersedes = (older: ToastOptions, newer: ToastOptions) =>
  older.supersede === true && newer.supersede === true;

const replaces = (older: ToastOptions, newer: ToastOptions) =>
  sameType(older, newer) || supersedes(older, newer);

// Apart from `ToastProvider` so its `useVariants` read never destabilises
// `showToast`, which `toastService` dispatches through. Forwards ref and rest
// props: `GestureDetector` clones its child with `{ collapsable: false, ref }`.
function ToastCard({
  ref,
  message,
  detail,
  type,
  actionLabel,
  onActionPress,
  closable,
  onClosePress,
  interactive,
  topInset,
  animatedStyle,
  ...hostProps
}: {
  ref?: Ref<React.ComponentRef<typeof Animated.View>>;
  message?: string;
  detail?: string;
  type: ToastType;
  actionLabel?: string;
  onActionPress: () => void;
  /** Shows a close control: the toast stays until the person dismisses it. */
  closable: boolean;
  onClosePress: () => void;
  interactive: boolean;
  topInset: number;
  animatedStyle: ReturnType<typeof useAnimatedStyle>;
} & ViewProps) {
  const { t } = useTranslation('common');
  const iconName = TOAST_ICONS[type];
  const variantStyles = styles.useVariants({
    type: type === 'default' ? undefined : type,
  });

  const { margin } = usePageColumn();
  const animatedTheme = useAnimatedTheme();
  const surfaceStyle = useAnimatedStyle(() => {
    const theme = animatedTheme.get();
    const banner =
      type === 'default' ? undefined : theme.colors.alertBanner[type];
    return {
      left: margin + theme.spacing.md,
      right: margin + theme.spacing.md,
      marginTop: theme.spacing.md,
      paddingHorizontal: theme.spacing.md,
      paddingVertical: theme.spacing.base,
      borderRadius: theme.radii.lg,
      zIndex: theme.zIndex.toast,
      ...theme.shadows.md,
      backgroundColor: banner ? banner.bg : theme.colors.textPrimary,
      ...(banner
        ? {
            borderWidth: theme.borderWidth.hairline,
            borderColor: banner.border,
          }
        : { borderWidth: theme.borderWidth.none }),
    };
  });

  return (
    <Animated.View
      ref={ref}
      {...hostProps}
      testID={kitTestIDs.toast(type)}
      pointerEvents={interactive ? 'auto' : 'none'}
      // Safe-area offset applied as layout, not animation — see the entry
      // effect. `marginTop` (spacing.md) is the gap below it.
      style={[
        variantStyles.toastContainer,
        { top: topInset },
        surfaceStyle,
        animatedStyle,
      ]}
    >
      {/* The message is the accessible element, not the card: an accessible
          card hides the action inside it from VoiceOver. Android reads a live
          region on its own; iOS has none, so the provider announces there. */}
      <View
        style={variantStyles.content}
        accessibilityLiveRegion="polite"
        accessible
        accessibilityRole="alert"
        accessibilityLabel={accessibilityLabelOf(message, detail)}
      >
        {iconName ? (
          // One message line tall, so the icon centres on the first line of
          // a wrapped message or a message with a detail under it.
          <View style={variantStyles.iconSlot}>
            <ToastIcon name={iconName} type={type} />
          </View>
        ) : null}
        <View style={variantStyles.textColumn}>
          {/* Five lines hold a long name and what follows it at the largest
              text size; at the usual one a message takes one or two. */}
          <Text
            role="bodyStrong"
            style={variantStyles.toastText}
            testID={kitTestIDs.toastMessage}
            numberOfLines={5}
          >
            {message}
          </Text>
          {detail ? (
            <Text
              role="caption"
              style={variantStyles.toastText}
              testID={kitTestIDs.toastDetail}
              numberOfLines={3}
            >
              {detail}
            </Text>
          ) : null}
        </View>
      </View>
      {actionLabel ? (
        <Pressable onPress={onActionPress} style={variantStyles.actionButton}>
          <Text role="bodyStrong" style={variantStyles.actionText}>
            {actionLabel}
          </Text>
        </Pressable>
      ) : null}
      {closable ? (
        <Pressable
          onPress={onClosePress}
          accessibilityLabel={t('labels.close')}
          style={variantStyles.closeButton}
        >
          <ToastIcon name="close" type={type} />
        </Pressable>
      ) : null}
    </Animated.View>
  );
}

/**
 * Mounted as a LEAF last at the app root, so the card lands last in native
 * order: wrapping the navigator puts it under every header and under the
 * iOS 26 glass, which composites above RN siblings.
 */
export const ToastProvider: React.FC<{ children?: ReactNode }> = ({
  children,
}) => {
  const insets = useSafeAreaInsets();

  // Updater pattern lets two synchronous showToast() calls coordinate — the
  // second updater sees the first's result, no need for refs.
  const [{ current, queue, generation }, setQueue] = useState<ToastQueueState>({
    current: null,
    queue: [],
    generation: 0,
  });

  // The container never unmounts, so it keeps the outgoing toast while it
  // animates away: a null toast drops the type variant to the base background,
  // near-white in the dark theme.
  const [displayed, setDisplayed] = useState<ToastOptions | null>(null);
  if (current && current !== displayed) setDisplayed(current);

  const [screenReaderOn, setScreenReaderOn] = useState(false);
  useEffect(
    () => requirePlatform('screenReader').subscribe(setScreenReaderOn),
    [],
  );
  const awaitsPerson =
    current !== null && toastAwaitsPerson(current, screenReaderOn);

  const translateY = useSharedValue(TOAST.OFFSCREEN_Y);
  const translateX = useSharedValue(0);
  const opacity = useSharedValue(0);
  // Mirrors `generation` for the gesture worklet, which can't read state.
  const currentGeneration = useSharedValue(0);

  // Defined in RN scope so the gesture worklet can hand it to scheduleOnRN
  // with a primitive argument only.
  const dismissGeneration = (dismissedGeneration: number) => {
    animateDismiss(
      { translateY, translateX, opacity },
      dismissedGeneration,
      setQueue,
    );
  };

  // Rapid same-type calls coalesce into one toast that ends N seconds after the
  // LAST call, not a sequential parade. A replaced toast's action lapses with
  // it; the change it offered to undo stands.
  const showToast: ToastPresenter = opts => {
    if (opts.type) TOAST_HAPTICS[opts.type]?.();
    setQueue(prev => {
      const waiting = prev.queue.filter(q => !replaces(q, opts));
      if (!prev.current || replaces(prev.current, opts))
        return {
          current: opts,
          queue: waiting,
          generation: prev.generation + 1,
        };
      return { ...prev, queue: [...waiting, opts] };
    });
  };

  // Imperative bridge for non-React-tree callers (toastService).
  useEffect(() => {
    _setToastDispatch(showToast);
  });

  const showing = current !== null || queue.length > 0;
  useEffect(() => {
    _setToastsShowing(showing);
  }, [showing]);

  // translateY rests at 0 under a layout offset (`insets.top`), which can
  // change after the first frame, so it stays out of the spring target.
  useEffect(() => {
    if (!current) return;
    // `accessibilityLiveRegion` is Android-only; VoiceOver needs to be told.
    // Keyed on the generation, which changes on an in-place replace too, so a
    // superseding state announcement is read rather than swallowed.
    if (Platform.OS === 'ios' && current.message) {
      AccessibilityInfo.announceForAccessibility(
        accessibilityLabelOf(current.message, current.detail),
      );
    }
    currentGeneration.set(generation);
    if (translateY.get() < TOAST.ENTER_FROM_Y) {
      translateY.set(TOAST.ENTER_FROM_Y);
    }
    translateY.set(withSpring(0, motion.spring.TOAST_ENTER));
    translateX.set(0);
    opacity.set(withTiming(1, { duration: motion.timing.FAST }));
  }, [current, generation, currentGeneration, opacity, translateX, translateY]);

  // Armed in the commit the entry starts in. Re-running on an in-place replace
  // resets it, which coalesces spam. A toast awaiting the person arms none.
  useEffect(() => {
    if (!current || awaitsPerson) return;
    let id: ReturnType<typeof setTimeout> | undefined;
    const stopAsking = requirePlatform('screenReader').recommendedTimeout(
      toastHoldMs(current),
      holdMs => {
        id = setTimeout(
          () =>
            animateDismiss(
              { translateY, translateX, opacity },
              generation,
              setQueue,
            ),
          holdMs,
        );
      },
    );
    return () => {
      stopAsking();
      clearTimeout(id);
    };
  }, [current, generation, awaitsPerson, opacity, translateX, translateY]);

  // After dismissal, give it a beat before popping the next queued toast.
  useEffect(() => {
    if (current || queue.length === 0) return;
    const id = setTimeout(() => {
      setQueue(prev => {
        if (prev.current || prev.queue.length === 0) return prev;
        const [next, ...rest] = prev.queue;
        if (!next) return prev;
        return { current: next, queue: rest, generation: prev.generation + 1 };
      });
    }, TOAST.QUEUE_DELAY);
    return () => clearTimeout(id);
  }, [current, queue.length]);

  const panGesture = usePanGesture({
    minDistance: 10,
    onUpdate: event => {
      // Drag up only — the toast rests at its laid-out position (translateY 0).
      if (event.translationY < 0) {
        translateY.set(event.translationY);
      }
      translateX.set(event.translationX);
    },
    onDeactivate: event => {
      const shouldDismiss =
        event.translationY < -TOAST.SWIPE_THRESHOLD ||
        Math.abs(event.translationX) > TOAST.SWIPE_THRESHOLD;
      if (shouldDismiss) {
        scheduleOnRN(dismissGeneration, currentGeneration.get());
      } else {
        translateY.set(withSpring(0, motion.spring.TOAST_ENTER));
        translateX.set(withSpring(0, motion.spring.TOAST_ENTER));
      }
    },
  });

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: translateY.get() },
      { translateX: translateX.get() },
    ],
    opacity: opacity.get(),
  }));

  const handleActionPress = () => {
    if (current?.action) {
      current.action.onPress();
      dismissGeneration(generation);
    }
  };

  const handleClosePress = () => {
    if (current) dismissGeneration(generation);
  };

  return (
    <>
      {children}
      <GestureDetector gesture={panGesture}>
        <ToastCard
          message={displayed?.message}
          detail={displayed?.detail}
          type={displayed?.type ?? 'default'}
          actionLabel={displayed?.action?.label}
          onActionPress={handleActionPress}
          closable={
            displayed !== null && toastAwaitsPerson(displayed, screenReaderOn)
          }
          onClosePress={handleClosePress}
          interactive={current != null}
          topInset={insets.top}
          animatedStyle={animatedStyle}
        />
      </GestureDetector>
    </>
  );
};

const styles = StyleSheet.create(theme => ({
  // Themed surface values are in `surfaceStyle`; `top` comes from the
  // safe-area inset at the call site.
  toastContainer: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    borderCurve: 'continuous',
  },
  content: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing.sm,
  },
  iconSlot: {
    height: theme.type.bodyStrong.lineHeight,
    justifyContent: 'center',
  },
  textColumn: {
    flex: 1,
  },
  toastText: {
    color: theme.colors.textInverse,
    variants: {
      type: {
        success: { color: theme.colors.alertBanner.success.text },
        error: { color: theme.colors.alertBanner.error.text },
        warning: { color: theme.colors.alertBanner.warning.text },
        info: { color: theme.colors.alertBanner.info.text },
      },
    },
  },
  // The buttons are laid out at what they draw, their targets pulled to the
  // floor: the close's start meets the action's, its end the card's edge.
  actionButton: {
    minWidth: theme.sizes.touchTarget.min,
    minHeight: theme.sizes.touchTarget.min,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: theme.spacing.sm,
    paddingHorizontal: theme.spacing.sm,
    marginVertical: Math.min(
      0,
      (theme.type.bodyStrong.lineHeight +
        2 * theme.spacing.xs -
        theme.sizes.touchTarget.min) /
        2,
    ),
  },
  closeButton: {
    minWidth: theme.sizes.touchTarget.min,
    minHeight: theme.sizes.touchTarget.min,
    justifyContent: 'center',
    paddingStart: theme.spacing.sm,
    marginEnd:
      theme.spacing.sm +
      theme.sizes.icon.sm +
      theme.spacing.xs -
      theme.sizes.touchTarget.min,
    marginVertical:
      (theme.sizes.icon.sm +
        2 * theme.spacing.xs -
        theme.sizes.touchTarget.min) /
      2,
  },
  actionText: {
    textDecorationLine: 'underline',
    color: theme.colors.textInverse,
    variants: {
      type: {
        success: { color: theme.colors.alertBanner.success.text },
        error: { color: theme.colors.alertBanner.error.text },
        warning: { color: theme.colors.alertBanner.warning.text },
        info: { color: theme.colors.alertBanner.info.text },
      },
    },
  },
}));
