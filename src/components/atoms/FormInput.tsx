import React from 'react';
import type { TextInputProps, ViewStyle } from 'react-native';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { FormFieldWrapper } from '#components/atoms/FormFieldWrapper';
import { singleLineInputStyle } from '#components/atoms/singleLineInputStyle';
import { BoxedTextInput } from '#components/atoms/BoxedTextInput';
import { assignRef, type FocusableInputRef } from './inputRef';
import { useLabelledField } from '#hooks/ui/useFieldAccessibility';

interface FormInputProps extends Omit<TextInputProps, 'style'> {
  label: string;
  error?: string;
  required?: boolean;
  containerStyle?: ViewStyle;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** Optional element rendered inside the input on the right (e.g. an icon button). */
  trailing?: React.ReactNode;
  /**
   * The input, for a host that only focuses it (react-hook-form, a chained
   * form), inside a sheet or out.
   */
  ref?: React.Ref<FocusableInputRef>;
}

export const FormInput: React.FC<FormInputProps> = ({
  label,
  error,
  required = false,
  containerStyle,
  accessibilityLabel,
  accessibilityHint,
  trailing,
  ref,
  ...textInputProps
}) => {
  const variantStyles = styles.useVariants({
    hasTrailing: !!trailing,
    multiline: !!textInputProps.multiline,
  });

  const field = useLabelledField({
    label,
    required,
    error,
    accessibilityLabel,
    accessibilityHint,
  });
  const inputProps = {
    style: variantStyles.input,
    accessible: true,
    ...field.inputProps,
    accessibilityState: { disabled: textInputProps.editable === false },
    ...textInputProps,
  };

  return (
    <FormFieldWrapper
      label={label}
      error={error}
      required={required}
      containerStyle={containerStyle}
      labelProps={field.labelProps}
    >
      <View style={variantStyles.inputContainer}>
        <BoxedTextInput
          ref={node => assignRef(ref, node)}
          invalid={!!error}
          {...inputProps}
        />
        {!!trailing && <View style={variantStyles.trailing}>{trailing}</View>}
      </View>
    </FormFieldWrapper>
  );
};

const styles = StyleSheet.create(theme => ({
  inputContainer: {
    position: 'relative',
  },
  input: {
    color: theme.colors.textPrimary,
    variants: {
      multiline: {
        false: singleLineInputStyle(theme),
        true: {
          ...theme.type.body,
          paddingHorizontal: theme.spacing.md,
          paddingVertical: theme.spacing.base,
          textAlignVertical: 'top',
        },
      },
      hasTrailing: {
        true: { paddingRight: theme.sizes.button.md + theme.spacing.sm },
      },
    },
  },
  trailing: {
    position: 'absolute',
    right: 4,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
  },
}));
