import React, { useRef } from 'react';
import type { ScrollViewProps } from 'react-native';
import type {
  KeyboardAwareScrollViewProps,
  KeyboardAwareScrollViewRef,
} from 'react-native-keyboard-controller';
import { UnistylesRuntime } from 'react-native-unistyles';
import { BottomSheetKeyboardAwareScrollView } from '#components/atoms/BottomSheetKeyboardAwareScrollView';
import { KEYBOARD_TAPS } from '#components/atoms/keyboardTaps';
import {
  ScrollToViewProvider,
  type ScrollToView,
} from '#context/ScrollToViewContext';
import { bringIntoView } from '#hooks/ui/useFocusedFieldInView';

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
}) => {
  const ref = useRef<KeyboardAwareScrollViewRef>(null);
  const scrollToView: ScrollToView = (view, list) => {
    if (!ref.current) return 0;
    return bringIntoView(ref.current, {
      from: view,
      through: list,
      gap: UnistylesRuntime.getTheme().spacing.md,
      animated: true,
    });
  };

  return (
    <BottomSheetKeyboardAwareScrollView ref={ref} {...KEYBOARD_TAPS} {...rest}>
      <ScrollToViewProvider value={scrollToView}>
        {children}
      </ScrollToViewProvider>
    </BottomSheetKeyboardAwareScrollView>
  );
};
