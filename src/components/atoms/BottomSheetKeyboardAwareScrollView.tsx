import type { FC, PropsWithChildren, Ref } from 'react';
import type { ScrollViewProps } from 'react-native';
import type {
  KeyboardAwareScrollViewProps,
  KeyboardAwareScrollViewRef,
} from 'react-native-keyboard-controller';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import {
  SCROLLABLE_TYPE,
  createBottomSheetScrollableComponent,
} from '@gorhom/bottom-sheet';
import Reanimated from 'react-native-reanimated';
import { withUnistyles } from 'react-native-unistyles';
import { focusedFieldClearance } from '#theme/focusedFieldClearance';

const AnimatedScrollView = Reanimated.createAnimatedComponent(
  KeyboardAwareScrollView,
);

const BottomSheetKeyboardAwareScrollViewBase =
  createBottomSheetScrollableComponent(
    SCROLLABLE_TYPE.SCROLLVIEW,
    AnimatedScrollView,
  ) as FC<
    PropsWithChildren<ScrollViewProps & KeyboardAwareScrollViewProps> & {
      ref?: Ref<KeyboardAwareScrollViewRef>;
    }
  >;

// `bottomOffset` defaults to `focusedFieldClearance`; the library's own default
// of 0 lands a focused input flush against the keyboard. A call-site value wins,
// and so does an explicit `undefined`: the merge iterates keys, not values.
export const BottomSheetKeyboardAwareScrollView = withUnistyles(
  BottomSheetKeyboardAwareScrollViewBase,
  (theme, rt) => ({
    bottomOffset: focusedFieldClearance(theme, rt.fontScale),
  }),
);
