import React from 'react';
import { StyleSheet } from 'react-native-unistyles';
import { AppPressable } from '#components/atoms/AppPressable';
import { Text } from '#components/atoms/Text';

interface TextLinkProps {
  label: string;
  onPress: () => void;
  /** Reads in plain tertiary text, as a bar's disabled text action does. */
  disabled?: boolean;
  /** Only when the label alone under-describes the action. */
  accessibilityLabel?: string;
  testID?: string;
}

/**
 * An action set as accent text: no fill, border or padding of its own. It lays
 * out at its text's height; the whole touch target is pulled into the room
 * around it, as a bar's actions are. It takes its parent's alignment, so in a
 * column it sits in a row to keep its own width.
 */
export const TextLink: React.FC<TextLinkProps> = ({
  label,
  onPress,
  disabled = false,
  accessibilityLabel,
  testID,
}) => (
  <AppPressable
    onPress={onPress}
    disabled={disabled}
    style={styles.target}
    accessibilityLabel={accessibilityLabel}
    accessibilityState={{ disabled }}
    testID={testID}
  >
    <Text role="label" tone={disabled ? 'tertiary' : 'accent'}>
      {label}
    </Text>
  </AppPressable>
);

const styles = StyleSheet.create((theme, rt) => ({
  // The touch target is a box at the platform floor (`hitSlop` never reaches
  // past the parent on Android), pulled by its slack so only the text takes
  // room in the layout. Enlarged text leaves less slack, then none.
  target: {
    minHeight: theme.sizes.touchTarget.min,
    justifyContent: 'center',
    marginVertical:
      -Math.max(
        0,
        theme.sizes.touchTarget.min -
          theme.type.label.lineHeight *
            Math.min(rt.fontScale, theme.maxFontScaleMultiplier),
      ) / 2,
  },
}));
