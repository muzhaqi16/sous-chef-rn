import React, { useState, useEffect, useRef } from 'react';
import { Platform, ScrollView, View } from 'react-native';
import { Pressable } from '#components/atoms/themedComponents';
import { AppModal } from '#components/atoms/AppModal';
import { AppPressable } from '#components/atoms/AppPressable';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { StyleSheet } from 'react-native-unistyles';
import { alertService } from '#services/alertService';
import type { AlertButton, AlertEntry } from '#platform/presenters';
import { ALERT } from '#constants/animations';
import { Text } from '#components/atoms/Text';
import { zIndex } from '#theme/foundations/zIndex';
import { motion } from '#theme/motion';
import { kitTestIDs } from '#components/testIDs';
import { useModalPresence } from '#components/providers/OverlayBackdropProvider';

interface AlertCardProps {
  entry: AlertEntry;
  stackIndex: number;
  onAnswer: (button: AlertButton) => void;
  onDismiss: (id: number) => void;
}

const AlertCard: React.FC<AlertCardProps> = ({
  entry,
  stackIndex,
  onAnswer,
  onDismiss,
}) => {
  const scale = useSharedValue(ALERT.ENTER_SCALE_FROM);
  const opacity = useSharedValue(0);
  const dismissing = useRef(false);

  // Closure: a function argument serializes to an object across the worklet boundary.
  const handleDismissEntry = () => {
    onDismiss(entry.id);
  };

  useEffect(() => {
    const enter = {
      duration: motion.timing.STANDARD,
      easing: motion.easing.decelerate,
    };
    scale.set(withTiming(1, enter));
    opacity.set(withTiming(1, enter));
  }, [scale, opacity]);

  const handleButtonPress = (button: AlertButton) => {
    if (dismissing.current) return;
    dismissing.current = true;

    onAnswer(button);

    scale.set(
      withTiming(
        ALERT.EXIT_SCALE_TO,
        { duration: motion.timing.FAST },
        finished => {
          if (finished) {
            scheduleOnRN(handleDismissEntry);
          }
        },
      ),
    );
    opacity.set(withTiming(0, { duration: motion.timing.FAST }));
  };

  const isTop = stackIndex === 0;
  const depthScale = isTop ? 1 : ALERT.DEPTH_SCALE;
  const depthTranslateY = isTop ? 0 : ALERT.DEPTH_TRANSLATE_Y;
  const depthOpacity = isTop ? 1 : ALERT.DEPTH_OPACITY;

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.get() * depthOpacity,
    transform: [
      { scale: scale.get() * depthScale },
      { translateY: depthTranslateY },
    ],
  }));

  const isVerticalLayout = entry.buttons.length > 2;

  return (
    <Animated.View
      // Only the TOP card claims the stable id: `AlertStack` renders up to
      // ALERT.MAX_VISIBLE cards, and two matches fail a bare Detox `by.id`.
      testID={isTop ? kitTestIDs.alertModal : kitTestIDs.alertModalBehind}
      style={[
        styles.card,
        animatedStyle,
        { zIndex: zIndex.modal - stackIndex },
      ]}
      accessibilityViewIsModal={isTop}
    >
      {/* Scrolls at a large text size, so every button stays on screen */}
      <ScrollView alwaysBounceVertical={false}>
        <Text
          role="heading"
          align="center"
          style={styles.title}
          accessibilityRole="header"
        >
          {entry.title}
        </Text>
        {entry.message ? (
          <Text tone="secondary" align="center" style={styles.message}>
            {entry.message}
          </Text>
        ) : null}
      </ScrollView>
      <View
        style={[
          styles.buttonContainer,
          isVerticalLayout && styles.buttonContainerVertical,
        ]}
      >
        {entry.buttons.map((button, index) => {
          const isCancel = button.style === 'cancel';
          const isDestructive = button.style === 'destructive';

          return (
            <AppPressable
              key={index}
              // Index-keyed: the label is translated and `style` is optional, so
              // neither is a stable handle. Omitted on the stacked card, whose
              // unpressable buttons would still resolve for a Detox matcher.
              testID={isTop ? kitTestIDs.alertButton(index) : undefined}
              accessibilityRole="button"
              style={[
                styles.button,
                !isVerticalLayout && styles.buttonFlex,
                isCancel && styles.cancelButton,
                !isCancel && !isDestructive && styles.defaultButton,
                isDestructive && styles.destructiveButton,
              ]}
              onPress={() => handleButtonPress(button)}
            >
              <Text
                role="bodyStrong"
                align="center"
                style={[
                  styles.buttonText,
                  isCancel && styles.cancelButtonText,
                  isDestructive && styles.destructiveButtonText,
                  !isCancel && !isDestructive && styles.defaultButtonText,
                ]}
              >
                {button.text}
              </Text>
            </AppPressable>
          );
        })}
      </View>
    </Animated.View>
  );
};

/** Dismiss the top alert by answering with its cancel button (or single button). */
function dismissTopAlert(
  alerts: AlertEntry[],
  onAnswer: (button: AlertButton) => void,
  onDismiss: (id: number) => void,
) {
  const topAlert = alerts[alerts.length - 1];
  if (!topAlert) return;
  const cancelButton = topAlert.buttons.find(b => b.style === 'cancel');
  const [onlyButton] = topAlert.buttons;
  if (cancelButton) {
    onAnswer(cancelButton);
  } else if (onlyButton && topAlert.buttons.length === 1) {
    onAnswer(onlyButton);
  }
  onDismiss(topAlert.id);
}

/** Runs the actions that waited for the dialog to close, each once. */
function runWaiting(waiting: React.RefObject<(() => void)[]>) {
  const actions = waiting.current;
  waiting.current = [];
  for (const action of actions) action();
}

interface AlertStackProps {
  alerts: AlertEntry[];
  onAnswer: (button: AlertButton) => void;
  onDismiss: (id: number) => void;
}

const AlertStack: React.FC<AlertStackProps> = ({
  alerts,
  onAnswer,
  onDismiss,
}) => {
  const backdropOpacity = useSharedValue(0);

  useEffect(() => {
    backdropOpacity.set(
      withTiming(alerts.length > 0 ? ALERT.BACKDROP_OPACITY : 0, {
        duration: motion.timing.STANDARD,
      }),
    );
  }, [alerts.length, backdropOpacity]);

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: backdropOpacity.get(),
  }));

  const visibleAlerts = alerts.slice(-ALERT.MAX_VISIBLE).reverse();

  const handleBackdropPress = () => {
    dismissTopAlert(alerts, onAnswer, onDismiss);
  };

  return (
    <View style={styles.stackContainer}>
      <Animated.View style={[StyleSheet.absoluteFill, backdropStyle]}>
        <Pressable
          style={styles.backdropPressable}
          onPress={handleBackdropPress}
          accessible={false}
        />
      </Animated.View>

      {visibleAlerts.map((entry, index) => (
        <AlertCard
          key={entry.id}
          entry={entry}
          stackIndex={index}
          onAnswer={onAnswer}
          onDismiss={onDismiss}
        />
      ))}
    </View>
  );
};

/**
 * An alert nobody has to answer: every button only dismisses it, so a second copy
 * says nothing new. Anything with an `onPress` is a decision and is never
 * collapsed — dropping one drops the callback a caller is waiting on.
 */
const isInformational = (entry: AlertEntry): boolean =>
  entry.buttons.every(button => button.onPress == null);

/** Matches on rendered content (title + message) — what the user sees repeated. */
const isRedundant = (alerts: AlertEntry[], entry: AlertEntry): boolean =>
  isInformational(entry) &&
  alerts.some(
    existing =>
      isInformational(existing) &&
      existing.title === entry.title &&
      existing.message === entry.message,
  );

interface AlertProviderProps {
  children: React.ReactNode;
}

export const AlertProvider: React.FC<AlertProviderProps> = ({ children }) => {
  const [alerts, setAlerts] = useState<AlertEntry[]>([]);
  const waiting = useRef<(() => void)[]>([]);
  const open = alerts.length > 0;
  useModalPresence(open);

  useEffect(() => {
    alertService.init((entry: AlertEntry) => {
      // Without this a run of identical failures (every tap while the API is down)
      // stacks one modal per failure, each needing its own dismissal.
      setAlerts(prev => (isRedundant(prev, entry) ? prev : [...prev, entry]));
    });
  }, []);

  // Android drops its Dialog as `visible` turns false and reports nothing:
  // the waiting actions run a frame later.
  useEffect(() => {
    if (open || Platform.OS === 'ios') return;
    const frame = requestAnimationFrame(() => runWaiting(waiting));
    return () => cancelAnimationFrame(frame);
  }, [open]);

  const handleAnswer = (button: AlertButton) => {
    if (!button.onPress) return;
    if (button.afterClose) waiting.current.push(button.onPress);
    else button.onPress();
  };

  const handleDismiss = (id: number) => {
    setAlerts(prev => prev.filter(a => a.id !== id));
  };

  const handleRequestClose = () => {
    dismissTopAlert(alerts, handleAnswer, handleDismiss);
  };

  // An alert shown while the last one went waits for its own close.
  const handleClosed = () => {
    if (!open) runWaiting(waiting);
  };

  // Kept mounted and driven by `visible`: iOS reports the dismissal only then.
  return (
    <>
      {children}
      <AppModal
        transparent
        visible={open}
        presentationStyle="overFullScreen"
        onRequestClose={handleRequestClose}
        onDismiss={handleClosed}
        testID={kitTestIDs.alertWindow}
      >
        <AlertStack
          alerts={alerts}
          onAnswer={handleAnswer}
          onDismiss={handleDismiss}
        />
      </AppModal>
    </>
  );
};

const styles = StyleSheet.create((theme, rt) => ({
  stackContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  backdropPressable: {
    flex: 1,
    backgroundColor: theme.colors.black,
  },
  card: {
    position: 'absolute',
    borderCurve: 'continuous',
    minWidth: 300,
    maxWidth: { compact: '85%', medium: theme.sizes.modal.md },
    // Centred on the whole screen, so it clears the larger inset at both ends.
    maxHeight:
      rt.screen.height -
      2 * (Math.max(rt.insets.top, rt.insets.bottom) + theme.spacing.sm),
    margin: theme.spacing.mdPlus,
    padding: theme.spacing.mdPlus,
    borderRadius: theme.radii.lg,
    backgroundColor: theme.colors.surface,
    ...theme.shadows.lg,
  },
  title: {
    marginBottom: theme.spacing.sm,
  },
  message: {
    marginBottom: theme.spacing.md,
    lineHeight: theme.typography.fontSize.base * 1.5,
  },
  buttonContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: theme.spacing.base,
    gap: theme.spacing.sm,
  },
  buttonContainerVertical: {
    flexDirection: 'column',
  },
  button: {
    padding: theme.spacing.base,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: theme.sizes.button.md,
  },
  buttonFlex: {
    flex: 1,
  },
  defaultButton: {
    backgroundColor: theme.colors.primary,
  },
  cancelButton: {
    backgroundColor: theme.colors.background,
  },
  destructiveButton: {
    backgroundColor: theme.colors.error,
  },
  buttonText: {},
  defaultButtonText: {
    color: theme.colors.onPrimary,
  },
  cancelButtonText: {
    color: theme.colors.textSecondary,
  },
  destructiveButtonText: {
    color: theme.colors.onError,
  },
}));
