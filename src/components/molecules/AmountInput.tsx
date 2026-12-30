import React, { useState } from 'react';
import { IconButton, type IconButtonProps } from '#components/atoms/IconButton';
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
import { useLastOne } from '#hooks/ui/useLastOne';
import { singleLineInputStyle } from '#components/atoms/singleLineInputStyle';
import { Text } from '#components/atoms/Text';
import { kitTestIDs } from '#components/testIDs';
import {
  PartSlider,
  type PartSliderProps,
} from '#components/molecules/PartSlider';
import { DropdownStack } from '#components/atoms/DropdownStack';
import { FieldRow } from '#components/atoms/FieldRow';
import { amountStepOf, takesParts, type AmountUnit } from '#domain/partLevels';

interface AmountInputProps {
  label?: string;
  value: string;
  onChangeText: (text: string) => void;
  /** Validation message, rendered under the counter with a red border, as `FormInput` does. */
  error?: string;
  placeholder?: string;
  min?: number;
  /** What − and + move by, where the unit does not say. */
  step?: number;
  /**
   * The unit the amount is in, null while none is known: it says what − and +
   * move by, and gives a slider over the last one. Left out for what no part of
   * one is asked for, such as people or minutes.
   */
  unit?: AmountUnit | null;
  /**
   * How much of the unit one is, of what is only recorded whole: 1 for sized
   * packages and eggs, which take no slider, 1/12 for a dozen eggs, whose
   * slider stops at whole ones. Null or left out where a part is an amount.
   */
  wholeOne?: number | null;
  /** The field the unit is picked in, beside the number; the slider runs under both. */
  unitField?: React.ReactNode;
  disabled?: boolean;
  required?: boolean;
  /** How a stepped value is written; `decimal`, as in whole grams, takes no `/`. */
  notation?: QuantityNotation;
  testID?: string;
  /** The field, for a host that focuses it; attached in a sheet or out. */
  ref?: React.Ref<FocusableInputRef>;
  /** Where the return key moves on to, as in a chained form. */
  returnKeyType?: TextInputProps['returnKeyType'];
  submitBehavior?: TextInputProps['submitBehavior'];
  onSubmitEditing?: () => void;
  /** One control beside the counter: "Use all". */
  accessory?: React.ReactNode;
  /** What the amount comes to: "Remaining: 6 oz". */
  says?: string | null;
  /** More on what it comes to, under `says`, such as what it converts to. */
  children?: React.ReactNode;
  /** What the slider is over, where that is not the last one of the amount; null for none. */
  slider?: Omit<PartSliderProps, 'says'> | null;
  /**
   * The number with − and + alone, for a row of scanned packages, which are
   * counted whole and whose sheet asks the rest: `label` is only spoken.
   */
  numberAlone?: boolean;
  onBlur?: () => void;
}

/**
 * How an amount is asked for, on every screen: a number with − and +, what it
 * comes to, and a slider for the part of one. The number also takes "1/2".
 */
export const AmountInput: React.FC<AmountInputProps> = ({
  label,
  value,
  onChangeText,
  error,
  min = 0,
  placeholder = String(min),
  unit,
  wholeOne = null,
  step = amountStepOf(unit, wholeOne),
  unitField,
  disabled = false,
  required = false,
  notation: askedNotation,
  testID,
  ref,
  returnKeyType,
  submitBehavior,
  onSubmitEditing,
  accessory,
  says,
  children,
  slider,
  numberAlone = false,
  onBlur,
}) => {
  const { t } = useTranslation('common');
  const isWhole = wholeOne === 1 || (!!unit && !takesParts(unit));
  const notation = askedNotation ?? (isWhole ? 'decimal' : 'mixed');
  const field = useLabelledField({
    label: numberAlone ? undefined : label,
    required,
    error,
    accessibilityLabel: label
      ? t('a11y.valueSuffix', { label })
      : t('a11y.quantityValue'),
    accessibilityHint: t('amountInput.hint'),
  });
  const [isFocused, setIsFocused] = useState(false);
  // `error` last so an invalid value stays visibly invalid while focused —
  // the focus ring would otherwise paint over the thing being reported.
  const variantStyles = styles.useVariants({
    focused: isFocused,
    disabled,
    error: !!error,
    numberAlone,
  });

  // Blank steps from none. Text that reads as no amount is not stepped over: it
  // would be lost with no undo.
  const typed = value.trim() === '' ? 0 : parseFractionalInput(value);
  const cannotStep = disabled || typed === null;
  const cannotStepDown = cannotStep || (numberAlone && typed <= min);
  const stepBy = (change: number) => (e?: GestureResponderEvent) => {
    e?.stopPropagation();
    if (cannotStep) return;
    onChangeText(
      formatQuantityForInput(Math.max(min, typed + change), { notation }),
    );
  };

  const inputProps: TextInputProps = {
    style: variantStyles.input,
    value,
    onChangeText,
    onFocus: () => setIsFocused(true),
    onBlur: () => {
      setIsFocused(false);
      onBlur?.();
    },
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

  // A list draws many of these: in a row the glyphs stand without their fill.
  const stepperLook = (
    enabled: boolean,
  ): Pick<IconButtonProps, 'size' | 'tone' | 'filled' | 'style'> =>
    numberAlone
      ? { size: 'sm', tone: 'primary' }
      : {
          size: 'xs',
          tone: enabled ? 'onPrimary' : 'iconDisabled',
          filled: { size: 'md', tone: 'primary', shape: 'rounded' },
          style: variantStyles.stepper,
        };
  const valueHint = value ? t('a11y.currentQuantity', { value }) : undefined;
  const counter = (
    <View style={variantStyles.container}>
      <IconButton
        name="remove-outline"
        {...stepperLook(!cannotStepDown)}
        onPress={stepBy(-step)}
        accessibilityLabel={t('amountInput.decrease')}
        accessibilityHint={valueHint}
        accessibilityRole="button"
        disabled={cannotStepDown}
        testID={testID ? kitTestIDs.amountDecrease(testID) : undefined}
      />

      <QuantityTextInput
        ref={node => assignRef(ref, node)}
        {...inputProps}
        takesFractions={notation !== 'decimal'}
      />

      <IconButton
        name="add"
        {...stepperLook(!cannotStep)}
        onPress={stepBy(step)}
        accessibilityLabel={t('amountInput.increase')}
        accessibilityHint={valueHint}
        accessibilityRole="button"
        disabled={cannotStep}
        testID={testID ? kitTestIDs.amountIncrease(testID) : undefined}
      />
    </View>
  );

  const { others, ...last } = useLastOne(value, onChangeText, wholeOne);
  const overLastOne: Omit<PartSliderProps, 'says'> | null =
    unit === undefined || isWhole
      ? null
      : {
          ...last,
          label: t(others > 0 ? 'partSlider.ofLast' : 'partSlider.ofOne'),
          isLabelShown: others > 0,
          of: unit?.isContainer ? 'package' : 'one',
          disabled,
          testID: testID ? kitTestIDs.partSlider(testID) : undefined,
        };
  const shownSlider = slider === undefined ? overLastOne : slider;

  if (numberAlone) return counter;

  const amount = (
    <View style={variantStyles.labelled}>
      {label ? (
        <Label required={required} {...field.labelProps}>
          {label}
        </Label>
      ) : null}
      {/* Not one accessible element: that hides the field from VoiceOver,
            so a value could only be stepped, never typed. */}
      <View style={variantStyles.row}>
        {counter}
        {accessory}
      </View>
      {error ? (
        <Text role="error" tone="error">
          {error}
        </Text>
      ) : null}
      {says ? (
        <Text role="caption" tone="secondary">
          {says}
        </Text>
      ) : null}
      {children}
    </View>
  );

  return (
    <View style={variantStyles.amount}>
      {/* The unit's suggestions open over the slider. */}
      <DropdownStack>
        {unitField ? (
          <FieldRow>
            {amount}
            {unitField}
          </FieldRow>
        ) : (
          amount
        )}
        {shownSlider ? <PartSlider {...shownSlider} says={says} /> : null}
      </DropdownStack>
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  amount: {
    gap: theme.spacing.sm,
  },
  // A label over its control: the field spaces them, the label carries no margin.
  labelled: {
    gap: theme.spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  container: {
    flex: 1,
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
      numberAlone: {
        true: {
          flex: 0,
          paddingHorizontal: 0,
          height: theme.sizes.touchTarget.min,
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
      numberAlone: {
        true: {
          flex: 0,
          minWidth: theme.spacing.xl,
        },
      },
    },
  },
}));
