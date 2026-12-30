import { useState } from 'react';
import type { TextInputProps } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';

interface FieldBoxInput extends Pick<TextInputProps, 'onFocus' | 'onBlur'> {
  /** The field shows an error, which its box keeps while it is typed in. */
  invalid: boolean;
  disabled?: boolean;
}

/**
 * The box of a field that is typed in, its edge telling where the typing goes:
 * `box` styles the view that draws it, `focusProps` go on the input inside.
 */
export function useFieldBox({
  invalid,
  disabled = false,
  onFocus,
  onBlur,
}: FieldBoxInput) {
  const [isFocused, setIsFocused] = useState(false);
  // A field disabled or taken away while it has the focus may report no blur.
  if (disabled && isFocused) setIsFocused(false);
  const variantStyles = styles.useVariants({
    focused: isFocused,
    disabled,
    invalid,
  });

  const focusProps: Pick<TextInputProps, 'onFocus' | 'onBlur'> = {
    onFocus: event => {
      setIsFocused(true);
      onFocus?.(event);
    },
    onBlur: event => {
      setIsFocused(false);
      onBlur?.(event);
    },
  };

  return { box: variantStyles.box, isFocused, focusProps };
}

const styles = StyleSheet.create(theme => ({
  box: {
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.controlBorder,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    backgroundColor: theme.colors.inputBackground,
    // Groups merge in the order written: `invalid` last keeps a field in error
    // red while it has the focus.
    variants: {
      focused: {
        true: { borderColor: theme.colors.primary },
      },
      disabled: {
        true: { borderColor: theme.colors.border },
      },
      invalid: {
        true: { borderColor: theme.colors.error },
      },
    },
  },
}));
