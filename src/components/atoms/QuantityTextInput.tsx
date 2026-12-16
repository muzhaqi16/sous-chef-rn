import React from 'react';
import { ThemedTextInput } from '#components/atoms/themedComponents';
import { quantityKeypadTypesFractions } from '#utils/quantityKeypad';

// Every start of a quantity, `,` as well as `.` for a comma-locale keypad:
// "1 1/" can still become one, "1a" cannot.
const QUANTITY_START = /^(\d+([.,]\d*|\s+(\d+(\/\d*)?)?|\/\d*)?)?$/;

type QuantityTextInputProps = Omit<
  React.ComponentProps<typeof ThemedTextInput>,
  'keyboardType'
>;

/**
 * The field a quantity is typed in. It opens the device's quantity keypad, and
 * a keystroke no quantity starts with (a hardware key, a pasted word) is
 * dropped: TextInput puts its `value` back.
 */
export const QuantityTextInput = ({
  onChangeText,
  ...rest
}: QuantityTextInputProps) => (
  <ThemedTextInput
    {...rest}
    // The decimal pad has no `/` or space; `formatQuantityForInput` seeds
    // decimals where it opens.
    keyboardType={
      quantityKeypadTypesFractions() ? 'numbers-and-punctuation' : 'decimal-pad'
    }
    onChangeText={text => {
      if (QUANTITY_START.test(text.trim())) onChangeText?.(text);
    }}
  />
);
