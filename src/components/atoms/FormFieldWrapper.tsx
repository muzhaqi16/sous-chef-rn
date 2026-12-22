import React from 'react';
import type { ViewStyle } from 'react-native';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Text } from '#components/atoms/Text';
import { Label } from '#components/atoms/Label';
import type { TextProps } from '#components/atoms/Text';
import { kitTestIDs } from '#components/testIDs';

interface FormFieldWrapperProps {
  label: string;
  error?: string;
  /** Under the control while there is no error, which takes its place. */
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
  containerStyle?: ViewStyle;
  accessibilityLabel?: string;
  /** `useLabelledField`'s, for a wrapped text input. */
  labelProps?: Pick<TextProps, 'nativeID' | 'accessibilityLabel'>;
  /** The field's input id; its error text takes `kitTestIDs.inputError` of it. */
  inputTestID?: string;
}

/**
 * A reusable wrapper component for form fields that provides consistent
 * label, required indicator, and error message styling.
 */
export const FormFieldWrapper: React.FC<FormFieldWrapperProps> = ({
  label,
  error,
  hint,
  required = false,
  children,
  containerStyle,
  accessibilityLabel,
  labelProps,
  inputTestID,
}) => {
  return (
    <View
      style={containerStyle}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="none"
    >
      <View style={styles.labelled}>
        <Label required={required} {...labelProps}>
          {label}
        </Label>
        {children}
      </View>
      {error ? (
        <Text
          role="error"
          tone="error"
          style={styles.errorText}
          testID={inputTestID ? kitTestIDs.inputError(inputTestID) : undefined}
        >
          {error}
        </Text>
      ) : hint ? (
        <Text role="caption" tone="tertiary" style={styles.errorText}>
          {hint}
        </Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  // A label over its control: the field spaces them, the label carries no margin.
  labelled: {
    gap: theme.spacing.sm,
  },
  errorText: {
    marginTop: theme.spacing.xs,
  },
}));
