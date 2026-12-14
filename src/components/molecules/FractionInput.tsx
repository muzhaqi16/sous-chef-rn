import React, { useState } from 'react';
import { useTranslation } from '#i18n';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { FormFieldWrapper } from '#components/atoms/FormFieldWrapper';
import { singleLineInputStyle } from '#components/atoms/singleLineInputStyle';
import { ThemedTextInput } from '#components/atoms/themedComponents';
import { assignRef, type FocusableInputRef } from '#components/atoms/inputRef';
import { Text } from '#components/atoms/Text';
import { localizeNumericHint } from '#utils/formatters/number';

interface FractionInputProps {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  error?: string;
  label?: string;
  disabled?: boolean;
  testID?: string;
  required?: boolean;
  /** The input, for a host that only focuses it (react-hook-form). */
  ref?: React.Ref<FocusableInputRef>;
  /** One control drawn beside the input, under the label. */
  accessory?: React.ReactNode;
}

// `,` as well as `.`: the keypad on a comma-locale device offers no `.` at all,
// and `parseFractionalInput` accepts both.
const QUANTITY = /^\d+(\s+\d+\/\d+)?$|^\d+\/\d+$|^\d+[.,]?\d*$/;
// Every start of a QUANTITY: "1 1/" can still become one, "1a" cannot.
const QUANTITY_START = /^(\d+([.,]\d*|\s+(\d+(\/\d*)?)?|\/\d*)?)?$/;

const isValidFormat = (text: string): boolean =>
  text.trim() === '' || QUANTITY.test(text.trim());

/** Accepts decimals ("1.5"), simple fractions ("1/4") and mixed numbers ("1 1/4"). */
export const FractionInput: React.FC<FractionInputProps> = ({
  value,
  onChangeText,
  placeholder,
  error,
  label,
  disabled = false,
  testID,
  required = false,
  ref,
  accessory,
}) => {
  const { t } = useTranslation();
  const [isFocused, setIsFocused] = useState(false);

  // Android has no keypad with "/" and a space, so the full keyboard opens
  // there: a keystroke no quantity starts with is dropped, and TextInput puts
  // its `value` back.
  const handleChangeText = (text: string) => {
    if (QUANTITY_START.test(text.trim())) onChangeText(text);
  };

  const hasError = !!error || (!!value && !isValidFormat(value));
  // Same vocabulary as the hint below, with the device's separator substituted.
  const formatsHint = localizeNumericHint(t('fractionInput.formatsHint'));

  const variantStyles = styles.useVariants({
    focused: isFocused,
    error: hasError,
    disabled,
  });

  return (
    <FormFieldWrapper
      label={label ?? ''}
      error={hasError ? error ?? formatsHint : undefined}
      required={required}
      inputTestID={testID}
    >
      <View style={variantStyles.row}>
        <ThemedTextInput
          ref={node => assignRef(ref, node)}
          style={variantStyles.input}
          value={value}
          onChangeText={handleChangeText}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          placeholder={placeholder ?? formatsHint}
          // iOS's one keypad with "/" and a space: the value may be "1 1/2".
          keyboardType="numbers-and-punctuation"
          editable={!disabled}
          selectTextOnFocus
          testID={testID}
        />
        {accessory}
      </View>
      {!hasError && !!value && !!isFocused && (
        <Text role="caption" tone="secondary" style={variantStyles.hintText}>
          {formatsHint}
        </Text>
      )}
    </FormFieldWrapper>
  );
};

const styles = StyleSheet.create(theme => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  input: {
    ...singleLineInputStyle(theme),
    flex: 1,
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.controlBorder,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    color: theme.colors.textPrimary,
    backgroundColor: theme.colors.surface,
    variants: {
      focused: {
        true: {
          borderColor: theme.colors.primary,
          borderWidth: theme.borderWidth.medium,
        },
      },
      error: {
        true: { borderColor: theme.colors.error },
      },
      disabled: {
        true: {
          backgroundColor: theme.colors.surfaceVariant,
          opacity: theme.opacity.disabled,
        },
      },
    },
  },
  hintText: {
    marginTop: theme.spacing.xs,
  },
}));
