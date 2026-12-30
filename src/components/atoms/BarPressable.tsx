import React from 'react';
import {
  Platform,
  type AccessibilityProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { AppPressable } from '#components/atoms/AppPressable';
import { GesturePressable } from '#components/atoms/GesturePressable';

interface BarPressableProps
  extends Pick<
    AccessibilityProps,
    'accessibilityLabel' | 'accessibilityHint' | 'accessibilityState'
  > {
  onPress?: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  children: React.ReactNode;
}

/**
 * A button in a bar. iOS takes a tap in the platform's bar that no native
 * control answers for one on the status bar, and scrolls the page to its top;
 * RNGH's button is a native control. (iOS 27; seen on a simulator) Unistyles
 * doesn't restyle RNGH's, so `style` holds no colour: it would keep the old
 * theme's when the appearance changes.
 */
export const BarPressable: React.FC<BarPressableProps> = ({
  style,
  ...props
}) =>
  Platform.OS === 'ios' ? (
    <GesturePressable
      {...props}
      accessibilityRole="button"
      style={({ pressed }) => [style, pressed && styles.pressed]}
    />
  ) : (
    <AppPressable {...props} accessibilityRole="button" style={style} />
  );

const styles = StyleSheet.create(theme => ({
  pressed: {
    opacity: theme.opacity.pressed,
  },
}));
