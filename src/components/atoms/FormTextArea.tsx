import React from 'react';
import type { TextInputProps, ViewStyle } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { FormFieldWrapper } from '#components/atoms/FormFieldWrapper';
import { ThemedTextInput } from '#components/atoms/themedComponents';
import { useLabelledField } from '#hooks/ui/useFieldAccessibility';
import { assignRef, type FocusableInputRef } from './inputRef';

interface FormTextAreaProps
  extends Omit<TextInputProps, 'style' | 'multiline'> {
  label: string;
  error?: string;
  required?: boolean;
  containerStyle?: ViewStyle;
  inputStyle?: ViewStyle;
  numberOfLines?: number;
  /** The input, for a host that only focuses it (react-hook-form). */
  ref?: React.Ref<FocusableInputRef>;
}

export const FormTextArea: React.FC<FormTextAreaProps> = ({
  label,
  error,
  required = false,
  containerStyle,
  inputStyle,
  numberOfLines = 4,
  ref,
  accessibilityLabel,
  accessibilityHint,
  ...textInputProps
}) => {
  const field = useLabelledField({
    label,
    required,
    error,
    accessibilityLabel,
    accessibilityHint,
  });
  const variantStyles = styles.useVariants({ error: !!error });

  // Calculate height based on number of lines
  const inputHeight = numberOfLines * 24 + 24;

  return (
    <FormFieldWrapper
      label={label}
      error={error}
      required={required}
      containerStyle={containerStyle}
      labelProps={field.labelProps}
    >
      <ThemedTextInput
        ref={node => assignRef(ref, node)}
        style={[variantStyles.input, { height: inputHeight }, inputStyle]}
        multiline
        numberOfLines={numberOfLines}
        textAlignVertical="top"
        {...field.inputProps}
        {...textInputProps}
      />
    </FormFieldWrapper>
  );
};

const styles = StyleSheet.create(theme => ({
  input: {
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.controlBorder,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.base,
    ...theme.type.body,
    backgroundColor: theme.colors.surface,
    color: theme.colors.textPrimary,
    textAlignVertical: 'top',
    variants: {
      error: {
        true: { borderColor: theme.colors.error },
      },
    },
  },
}));
