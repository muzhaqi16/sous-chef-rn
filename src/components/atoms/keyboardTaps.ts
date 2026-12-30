import { Keyboard, Platform } from 'react-native';
import type { GestureResponderEvent, ScrollViewProps } from 'react-native';

/**
 * Measured on an SM-S908U1 (Android 16): with `handled`, a tap on a control
 * inside a scroll host is still spent dismissing the keyboard, so the control
 * never fires. `always` delivers it. iOS honours `handled`, and keeping it
 * there preserves dismiss-on-background-tap where it works.
 */
export const KEYBOARD_PERSIST_TAPS: ScrollViewProps['keyboardShouldPersistTaps'] =
  Platform.select({ android: 'always', default: 'handled' });

/**
 * Gives Android the background tap `always` takes away: one that lands on the
 * scroller itself, or on the content view it draws, and on nothing inside.
 */
const closeKeyboardOnBlankTap = ({
  target,
  currentTarget,
}: GestureResponderEvent): void => {
  if (Platform.OS !== 'android' || typeof target !== 'object') return;
  if (target === currentTarget || target.parentElement === currentTarget) {
    Keyboard.dismiss();
  }
};

/** What every vertical scroller does with a tap while the keyboard is up. */
export const KEYBOARD_TAPS = {
  keyboardShouldPersistTaps: KEYBOARD_PERSIST_TAPS,
  onTouchEnd: closeKeyboardOnBlankTap,
} satisfies ScrollViewProps;

/** A page's scroller also closes the keyboard as it is dragged; a sheet's stays. */
export const PAGE_KEYBOARD_TAPS = {
  ...KEYBOARD_TAPS,
  keyboardDismissMode: 'on-drag',
} satisfies ScrollViewProps;
