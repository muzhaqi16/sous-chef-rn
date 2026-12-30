import React from 'react';
import { ThemedTextInput } from '#components/atoms/themedComponents';
import { useFieldBox } from '#hooks/ui/useFieldBox';

type BoxedTextInputProps = React.ComponentProps<typeof ThemedTextInput> & {
  /** The field shows an error. */
  invalid: boolean;
};

/**
 * The text field that draws its own box. Where a button, a symbol or chips
 * share the box, `useFieldBox` goes on the view around them.
 */
export const BoxedTextInput = ({
  invalid,
  style,
  onFocus,
  onBlur,
  ...rest
}: BoxedTextInputProps) => {
  const { box, focusProps } = useFieldBox({ invalid, onFocus, onBlur });

  return (
    <ThemedTextInput {...rest} {...focusProps} style={[box, style].flat()} />
  );
};
