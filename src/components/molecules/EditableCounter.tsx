import React, { useState } from 'react';
import { IconButton } from '#components/atoms/IconButton';
import { useTranslation } from '#i18n';
import {
  View,
  type GestureResponderEvent,
  type TextInputProps,
} from 'react-native';
import { QuantityTextInput } from '#components/atoms/QuantityTextInput';
import { assignRef, type FocusableInputRef } from '#components/atoms/inputRef';
import { StyleSheet } from 'react-native-unistyles';
import { parseFractionalInput } from '#utils/fractionUtils';
import {
  formatQuantityForInput,
  type QuantityNotation,
} from '#utils/formatQuantity';
import { Label } from '#components/atoms/Label';
import { useLabelledField } from '#hooks/ui/useFieldAccessibility';
import { singleLineInputStyle } from '#components/atoms/singleLineInputStyle';
import { Text } from '#components/atoms/Text';

interface EditableCounterProps {
  label?: string;
  value: string;
  onChangeText: (text: string) => void;
  /** Validation message, rendered under the counter with a red border, as `FormInput` does. */
  error?: string;
  placeholder?: string;
  min?: number;
  step?: number;
  disabled?: boolean;
  required?: boolean;
  /** How a stepped value is written; `decimal` for a field whose parser takes no `/`. */
  notation?: QuantityNotation;
  testID?: string;
  /** The field, for a host that focuses it; attached in a sheet or out. */
  ref?: React.Ref<FocusableInputRef>;
  /** Where the return key moves on to, as in a chained form. */
  returnKeyType?: TextInputProps['returnKeyType'];
  submitBehavior?: TextInputProps['submitBehavior'];
  onSubmitEditing?: () => void;
}

/** Pill counter with +/- buttons and a quantity field; accepts fractions ("1/2"). */
export const EditableCounter: React.FC<EditableCounterProps> = ({
  label,
  value,
  onChangeText,
  error,
  placeholder = '1',
  min = 0,
  step = 1,
  disabled = false,
  required = false,
  notation = 'mixed',
  testID,
  ref,
  returnKeyType,
  submitBehavior,
  onSubmitEditing,
}) => {
  const { t } = useTranslation('common');
  const field = useLabelledField({
    label,
    required,
    error,
    accessibilityLabel: label
      ? t('a11y.valueSuffix', { label })
      : t('a11y.quantityValue'),
    accessibilityHint: t('editableCounter.hint'),
  });
  const [isFocused, setIsFocused] = useState(false);
  // `error` last so an invalid value stays visibly invalid while focused —
  // the focus ring would otherwise paint over the thing being reported.
  const variantStyles = styles.useVariants({
    focused: isFocused,
    disabled,
    error: !!error,
  });

  const handleIncrement = (e?: GestureResponderEvent) => {
    e?.stopPropagation();
    if (disabled) return;
    const currentValue = parseFractionalInput(value) ?? 0;
    onChangeText(formatQuantityForInput(currentValue + step, { notation }));
  };

  const handleDecrement = (e?: GestureResponderEvent) => {
    e?.stopPropagation();
    if (disabled) return;
    const currentValue = parseFractionalInput(value) ?? 0;
    onChangeText(
      formatQuantityForInput(Math.max(min, currentValue - step), { notation }),
    );
  };

  const inputProps: TextInputProps = {
    style: variantStyles.input,
    value,
    onChangeText,
    onFocus: () => setIsFocused(true),
    onBlur: () => setIsFocused(false),
    placeholder,
    editable: !disabled,
    selectTextOnFocus: true,
    textAlign: 'center',
    accessible: true,
    ...field.inputProps,
    testID,
    returnKeyType,
    submitBehavior,
    onSubmitEditing,
  };

  return (
    <View>
      <View style={variantStyles.labelled}>
        {label ? (
          <Label required={required} {...field.labelProps}>
            {label}
          </Label>
        ) : null}
        {/* Not one accessible element: that hides the field from VoiceOver,
            so a value could only be stepped, never typed. */}
        <View style={variantStyles.container}>
          <IconButton
            name="remove-outline"
            size="xs"
            tone={disabled ? 'iconDisabled' : 'onPrimary'}
            onPress={handleDecrement}
            accessibilityLabel={t('editableCounter.decrease')}
            accessibilityHint={t('a11y.currentQuantity', { value })}
            accessibilityRole="button"
            disabled={disabled}
            filled={{ size: 'md', tone: 'primary', shape: 'rounded' }}
            style={variantStyles.stepper}
          />

          <QuantityTextInput
            ref={node => assignRef(ref, node)}
            {...inputProps}
            takesFractions={notation !== 'decimal'}
            // Between the steppers of a half-width counter it would leave no
            // room for "1 1/4".
            slashKey="above"
          />

          <IconButton
            name="add"
            size="xs"
            tone={disabled ? 'iconDisabled' : 'onPrimary'}
            onPress={handleIncrement}
            accessibilityLabel={t('editableCounter.increase')}
            accessibilityHint={t('a11y.currentQuantity', { value })}
            accessibilityRole="button"
            disabled={disabled}
            filled={{ size: 'md', tone: 'primary', shape: 'rounded' }}
            style={variantStyles.stepper}
          />
        </View>
      </View>
      {error ? (
        <Text role="error" tone="error" style={variantStyles.errorText}>
          {error}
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
  container: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    height: theme.sizes.input.md,
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.borderLight,
    borderStyle: 'solid',
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    paddingHorizontal: theme.spacing.xs,
    variants: {
      focused: {
        true: {
          borderColor: theme.colors.primary,
          borderWidth: theme.borderWidth.medium,
        },
      },
      disabled: {
        true: {
          borderColor: theme.colors.border,
        },
      },
      error: {
        true: {
          borderColor: theme.colors.error,
          borderWidth: theme.borderWidth.medium,
        },
      },
    },
  },
  stepper: {
    zIndex: theme.zIndex.raised,
  },
  input: {
    ...singleLineInputStyle(theme),
    flex: 1,
    height: '100%',
    paddingHorizontal: 0,
    fontWeight: theme.type.bodyStrong.fontWeight,
    color: theme.colors.textPrimary,
    variants: {
      disabled: {
        true: { color: theme.colors.iconDisabled },
      },
    },
  },
}));
