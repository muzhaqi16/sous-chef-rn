import React, { useState } from 'react';
import type {
  StyleProp,
  TextProps as RNTextProps,
  TextStyle,
} from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { openWebUrl } from '#native/externalUrl';
import { hitSlop } from '#theme/foundations/sizes';
import { AppPressable } from './AppPressable';
import { Text, type TextRole, type TextTone } from './Text';

/** `caption` is a small underlined credit, such as a data source's notice. */
type LinkVariant = 'primary' | 'subtle' | 'caption';

const LOOK: Record<LinkVariant, { role: TextRole; tone: TextTone }> = {
  primary: { role: 'bodyStrong', tone: 'accent' },
  subtle: { role: 'bodyStrong', tone: 'onSurfaceVariant' },
  caption: { role: 'caption', tone: 'secondary' },
};

interface LinkProps
  extends Omit<RNTextProps, 'style' | 'onPress' | 'disabled' | 'role'> {
  children: React.ReactNode;
  onPress?: () => void;
  /** Opened on press in place of `onPress`, only when it is a web address. */
  href?: string;
  disabled?: boolean;
  testID?: string;
  variant?: LinkVariant;
  style?: StyleProp<TextStyle>;
  /**
   * Set for a link inside a sentence (nested in `Text`): it stays pressable
   * text on the line. On its own line a link is a pressable, which Android
   * exposes as a focusable, clickable node.
   */
  inline?: boolean;
}

export const Link: React.FC<LinkProps> = ({
  children,
  onPress,
  href,
  disabled = false,
  testID,
  variant = 'primary',
  style,
  inline = false,
  ...rest
}) => {
  const [pressed, setPressed] = useState(false);
  const handlePress =
    href === undefined
      ? onPress
      : () => {
          void openWebUrl(href);
        };
  const pressable = !disabled && !!handlePress;
  const look = LOOK[variant];

  if (!inline) {
    return (
      <AppPressable
        onPress={handlePress}
        disabled={disabled}
        accessibilityRole="link"
        testID={testID}
        style={[
          variant === 'caption' ? styles.caption : styles.target,
          disabled && styles.disabled,
        ]}
      >
        <Text
          role={look.role}
          tone={look.tone}
          {...rest}
          style={[variant === 'caption' && styles.underline, style]}
        >
          {children}
        </Text>
      </AppPressable>
    );
  }

  return (
    <Text
      role={look.role}
      {...rest}
      testID={testID}
      onPress={pressable ? handlePress : undefined}
      // Fade like a Pressable instead of iOS's grey box behind pressable text.
      suppressHighlighting
      onPressIn={pressable ? () => setPressed(true) : undefined}
      onPressOut={pressable ? () => setPressed(false) : undefined}
      accessibilityRole="link"
      accessibilityState={{ disabled }}
      tone={look.tone}
      style={[
        variant === 'caption' && styles.underline,
        disabled && styles.disabled,
        pressable && pressed && styles.pressed,
        style,
      ]}
    >
      {children}
    </Text>
  );
};

const styles = StyleSheet.create(theme => ({
  // A link on its own line is a whole target at the platform floor: the
  // padding widens the touch area, and the caption's matching negative margin
  // gives the layout back.
  target: {
    paddingVertical: Math.max(
      0,
      (theme.sizes.touchTarget.min - theme.type.bodyStrong.lineHeight) / 2,
    ),
  },
  caption: {
    padding: hitSlop.sm,
    margin: -hitSlop.sm,
  },
  underline: {
    textDecorationLine: 'underline',
  },
  disabled: {
    opacity: theme.opacity.disabled,
  },
  pressed: {
    opacity: theme.opacity.pressed,
  },
}));
