import React from 'react';
import type { ScrollViewProps } from 'react-native';
import type { KeyboardAwareScrollViewProps } from 'react-native-keyboard-controller';
import { BottomSheetKeyboardAwareScrollView } from '#components/atoms/BottomSheetKeyboardAwareScrollView';
import { KEYBOARD_TAPS } from '#components/atoms/keyboardTaps';

type Props = ScrollViewProps &
  KeyboardAwareScrollViewProps & { children: React.ReactNode };

/**
 * `BottomSheetScrollView` replacement for sheets containing inputs: scrolls the
 * focused input above the keyboard, and a tap works while it is up. The inputs
 * find the sheet themselves.
 */
export const BottomSheetFormScrollView: React.FC<Props> = ({
  children,
  ...rest
}) => (
  <BottomSheetKeyboardAwareScrollView {...KEYBOARD_TAPS} {...rest}>
    {children}
  </BottomSheetKeyboardAwareScrollView>
);
