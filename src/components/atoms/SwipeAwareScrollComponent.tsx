import type React from 'react';
import type { ScrollViewInstance, ScrollViewProps } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import { commonStyles } from '#styles/commonStyles';
import { PAGE_KEYBOARD_TAPS } from './keyboardTaps';
import { ThemedKeyboardAwareScrollView } from './themedComponents';

type KeyboardAwareProps = React.ComponentProps<
  typeof ThemedKeyboardAwareScrollView
>;

// The library types this prop as a `forwardRef` component, which Reanimated's
// own are not. (react-native-keyboard-controller, react-native-reanimated)
const AnimatedScrollView = Animated.createAnimatedComponent(
  ScrollView,
) as KeyboardAwareProps['ScrollViewComponent'];

interface SwipeAwareScrollComponentProps extends ScrollViewProps {
  /** Its rows hold fields: the focused one is kept above the keyboard. */
  clearsKeyboard?: boolean;
  /** `window` on a page that runs the window's whole width (`Screen`'s `width`). */
  width?: 'page' | 'window';
  /** A callback, as the two hosts' instances differ past what a scroll view has. */
  ref?: React.RefCallback<ScrollViewInstance>;
}

/**
 * A page's RNGH scroll host — FlashList's `renderScrollComponent` and a
 * standalone scroller alike. It spans the window and only its content keeps the
 * page's column, so a drag on the empty margin scrolls. RNGH's refresh control
 * throws outside an RNGH host, and RN turns `nestedScrollEnabled` on under a
 * `refreshControl`, parking the spinner.
 */
export const SwipeAwareScrollComponent = ({
  clearsKeyboard = false,
  width = 'page',
  contentContainerStyle,
  ...props
}: SwipeAwareScrollComponentProps) => {
  const content = [
    width === 'page' && commonStyles.pageColumn,
    contentContainerStyle,
  ];
  return clearsKeyboard ? (
    <ThemedKeyboardAwareScrollView
      ScrollViewComponent={AnimatedScrollView}
      nestedScrollEnabled={false}
      {...PAGE_KEYBOARD_TAPS}
      {...props}
      contentContainerStyle={content}
    />
  ) : (
    <ScrollView
      nestedScrollEnabled={false}
      {...PAGE_KEYBOARD_TAPS}
      {...props}
      contentContainerStyle={content}
    />
  );
};
