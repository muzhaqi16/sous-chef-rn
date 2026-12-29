import type React from 'react';
import type { ScrollViewProps } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import { KEYBOARD_DISMISS_MODE, KEYBOARD_PERSIST_TAPS } from './keyboardTaps';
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
}

/**
 * The app's RNGH scroll host — FlashList's `renderScrollComponent` and a
 * standalone scroller alike. RNGH's refresh control throws outside one, and RN
 * turns `nestedScrollEnabled` on under a `refreshControl`, parking the spinner.
 * A tap on a row or button works while a search still has the keyboard up.
 */
export const SwipeAwareScrollComponent = ({
  clearsKeyboard = false,
  ...props
}: SwipeAwareScrollComponentProps) =>
  clearsKeyboard ? (
    <ThemedKeyboardAwareScrollView
      ScrollViewComponent={AnimatedScrollView}
      nestedScrollEnabled={false}
      keyboardShouldPersistTaps={KEYBOARD_PERSIST_TAPS}
      keyboardDismissMode={KEYBOARD_DISMISS_MODE}
      {...props}
    />
  ) : (
    <ScrollView
      nestedScrollEnabled={false}
      keyboardShouldPersistTaps={KEYBOARD_PERSIST_TAPS}
      keyboardDismissMode={KEYBOARD_DISMISS_MODE}
      {...props}
    />
  );
