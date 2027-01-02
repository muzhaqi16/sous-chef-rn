import { useEffect, useRef } from 'react';
import {
  Dimensions,
  Keyboard,
  Platform,
  type KeyboardEvent,
  type KeyboardMetrics,
} from 'react-native';
import { KEYBOARD_STATUS, useBottomSheetInternal } from '@gorhom/bottom-sheet';
import { scheduleOnUI } from 'react-native-worklets';

type KeyboardStateValue = NonNullable<
  ReturnType<typeof useBottomSheetInternal>
>['animatedKeyboardState'];
type KeyboardState = ReturnType<KeyboardStateValue['get']>;

const claim = (keyboard: KeyboardStateValue, target: number) => {
  'worklet';
  keyboard.set(state => ({ ...state, target }));
};

const unclaim = (keyboard: KeyboardStateValue, target: number) => {
  'worklet';
  keyboard.set(state =>
    state.target === target ? { ...state, target: undefined } : state,
  );
};

const show = (
  keyboard: KeyboardStateValue,
  shown: Partial<Pick<KeyboardState, 'height' | 'easing' | 'duration'>>,
) => {
  'worklet';
  keyboard.set(state => ({
    ...state,
    ...shown,
    status: KEYBOARD_STATUS.SHOWN,
  }));
};

/** How much of the window's bottom the keyboard covers; none when it floats. */
const coveredBy = ({ height, screenY }: KeyboardMetrics): number => {
  const windowHeight = Dimensions.get('window').height;
  const reachesBottom = height > 0 && screenY + height >= windowHeight - 1;
  return reachesBottom ? Math.max(0, windowHeight - screenY) : 0;
};

const showOverWindow = (
  keyboard: KeyboardStateValue,
  opened: KeyboardEvent | null,
) => {
  const metrics = opened?.endCoordinates ?? Keyboard.metrics();
  if (!metrics) return;
  const height = coveredBy(metrics);
  scheduleOnUI(
    show,
    keyboard,
    opened
      ? { height, easing: opened.easing, duration: opened.duration }
      : { height },
  );
};

/**
 * Tells gorhom that the keyboard is a sheet's own while one of its inputs has
 * the focus. gorhom ignores a keyboard no input claims, so each platform takes
 * one of two ways, changed on the UI thread so that nothing comes between:
 *
 * - Android claims it, and gorhom reads the keyboard itself.
 * - iOS never does, and writes the height over the window instead. gorhom's own
 *   sum takes the window to fill the screen, so in a smaller one on an iPad it
 *   lifts the sheet and clips its content by far too much. Corrected after a
 *   claim it is too late: gorhom starts moving by its own height first, and
 *   keeps on if the right place is where the sheet already is.
 *
 * It rests on the keyboard's top edge being in the window's coordinates.
 * (@gorhom/bottom-sheet 5.2.14, react-native 0.88.2; seen on a simulator)
 */
export const useSheetKeyboard = () => {
  const { animatedKeyboardState } = useBottomSheetInternal();
  const heldAs = useRef<number | null>(null);
  // iOS opens the keyboard before it says which input took the focus.
  const opened = useRef<KeyboardEvent | null>(null);

  // An input that leaves with the keyboard up sends no blur.
  useEffect(
    () => () => {
      if (heldAs.current === null) return;
      scheduleOnUI(unclaim, animatedKeyboardState, heldAs.current);
    },
    [animatedKeyboardState],
  );

  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const showIfHeld = () => {
      if (heldAs.current === null) return;
      showOverWindow(animatedKeyboardState, opened.current);
    };
    const subscriptions = [
      Keyboard.addListener('keyboardWillShow', event => {
        opened.current = event;
        showIfHeld();
      }),
      Keyboard.addListener('keyboardWillHide', () => {
        opened.current = null;
      }),
      Dimensions.addEventListener('change', showIfHeld),
    ];
    return () => subscriptions.forEach(each => each.remove());
  }, [animatedKeyboardState]);

  return {
    hold: (target: number) => {
      heldAs.current = target;
      if (Platform.OS === 'ios') {
        showOverWindow(animatedKeyboardState, opened.current);
      } else {
        scheduleOnUI(claim, animatedKeyboardState, target);
      }
    },
    release: (target: number) => {
      heldAs.current = null;
      scheduleOnUI(unclaim, animatedKeyboardState, target);
    },
  };
};
