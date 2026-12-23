import type { ReactNode } from 'react';
import { IconButton } from '#components/atoms/IconButton';
import React, { useState } from 'react';
import { useTranslation } from '#i18n';
import type { TextInputProps, StyleProp, ViewStyle } from 'react-native';
import { View } from 'react-native';
import { Text } from '#components/atoms/Text';

/** The event passed to TextInput's onFocus/onBlur, derived from RN's own prop type. */
type TextInputFocusEvent = Parameters<
  NonNullable<TextInputProps['onFocus']>
>[0];

import styles from '#components/molecules/BaseInput/BaseInput.styles';
import {
  ThemedActivityIndicator,
  ThemedTextInput,
  type ThemedTextInputRef,
} from '#components/atoms/themedComponents';
import { Reveal } from '#components/atoms/Reveal';
import { kitTestIDs } from '#components/testIDs';
import { useLabelledField } from '#hooks/ui/useFieldAccessibility';

export interface BaseInputProps extends TextInputProps {
  label?: string;
  containerStyle?: StyleProp<ViewStyle>;
  errorMessage?: string;
  /**
   * An error a form shows itself (`DynamicFormFields`): announced on the input
   * and drawn on its border, never written under it here as well.
   */
  error?: string;
  /** Spoken with the name; the label draws no mark for it. */
  required?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  showClearIcon?: boolean;
  onClear?: () => void;
  /**
   * Handed to the underlying TextInput, inside a sheet or out. Focus is only
   * reachable imperatively in React Native, so moving from one field to the
   * next needs this.
   */
  ref?: React.Ref<ThemedTextInputRef>;
  /** Shows a spinner where the clear button would sit, while a query is out. */
  isLoading?: boolean;
}

export const BaseInput: React.FC<BaseInputProps> = ({
  label,
  containerStyle,
  errorMessage,
  error,
  leftIcon,
  rightIcon,
  showClearIcon = false,
  onClear,
  style,
  onFocus,
  onBlur,
  value,
  multiline,
  ref,
  isLoading = false,
  accessibilityLabel,
  accessibilityHint,
  required = false,
  ...textInputProps
}) => {
  const { t } = useTranslation('common');
  const fieldError = errorMessage ?? error;
  const field = useLabelledField({
    label,
    required,
    error: fieldError,
    accessibilityLabel,
    accessibilityHint,
  });
  const [isFocused, setIsFocused] = useState(false);
  // The last message stays through the close, so it shrinks away with it.
  const [shownError, setShownError] = useState(errorMessage);
  if (errorMessage && errorMessage !== shownError) setShownError(errorMessage);
  const showClear = showClearIcon && (value === undefined || value.length > 0);

  const variantStyles = styles.useVariants({
    focused: isFocused,
    error: Boolean(fieldError),
    rightIcon: rightIcon != null,
  });

  const handleFocus = (e: TextInputFocusEvent) => {
    setIsFocused(true);
    onFocus?.(e);
  };

  const handleBlur = (e: TextInputFocusEvent) => {
    setIsFocused(false);
    onBlur?.(e);
  };

  return (
    <View style={[variantStyles.container, containerStyle]}>
      {label != null && (
        <Text style={variantStyles.label} {...field.labelProps}>
          {label}
        </Text>
      )}
      {/* The error carries its own spacing, out of the container's gap: a
          gap would pop in as it opens. */}
      <View>
        <View style={variantStyles.inputContainer}>
          {leftIcon != null && (
            <View style={variantStyles.leftIconWrapper}>{leftIcon}</View>
          )}
          <ThemedTextInput
            ref={ref}
            style={[
              variantStyles.input,
              multiline && variantStyles.inputMultiline,
              rightIcon != null && variantStyles.inputWithRightIcon,
              style,
            ]}
            onFocus={handleFocus}
            onBlur={handleBlur}
            value={value}
            multiline={multiline}
            {...field.inputProps}
            {...textInputProps}
          />
          {!!isLoading && (
            <ThemedActivityIndicator
              size="small"
              style={variantStyles.leftIconWrapper}
              accessible
              accessibilityRole="progressbar"
              accessibilityLabel={t('labels.loading')}
            />
          )}
          {!isLoading && !!showClear && (
            <IconButton
              name="close"
              size="xsPlus"
              tone="textSecondary"
              onPress={() => onClear?.()}
              accessibilityLabel={t('labels.clearInput')}
              accessibilityRole="button"
              // Over the text's end padding, so the glyph sits the text's inset
              // from it; the target's slack insets it from the border.
              pulled="start"
            />
          )}
          {rightIcon != null && (
            <View style={variantStyles.rightIconWrapper}>{rightIcon}</View>
          )}
        </View>
        <Reveal open={!!errorMessage}>
          {shownError ? (
            <Text
              role="error"
              tone="error"
              testID={
                textInputProps.testID
                  ? kitTestIDs.inputError(textInputProps.testID)
                  : undefined
              }
              style={variantStyles.errorText}
            >
              {shownError}
            </Text>
          ) : null}
        </Reveal>
      </View>
    </View>
  );
};
