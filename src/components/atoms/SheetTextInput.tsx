import { useEffect, useRef } from 'react';
import type { TextInputInstance, TextInputProps } from 'react-native';
import { TextInput } from 'react-native-gesture-handler';
import { useBottomSheetInternal } from '@gorhom/bottom-sheet';
import { scheduleOnUI } from 'react-native-worklets';

type SheetKeyboard = NonNullable<
  ReturnType<typeof useBottomSheetInternal>
>['animatedKeyboardState'];

const holdKeyboard = (keyboard: SheetKeyboard, target: number) => {
  'worklet';
  keyboard.set(state => ({ ...state, target }));
};

const releaseKeyboard = (keyboard: SheetKeyboard, target: number) => {
  'worklet';
  keyboard.set(state =>
    state.target === target ? { ...state, target: undefined } : state,
  );
};

// RNGH's input, as gorhom's own is; the strict React Native types read its ref
// as a component's, where it hands back RN's input.
const GestureTextInput = TextInput as React.FC<
  TextInputProps & { ref?: React.Ref<TextInputInstance> }
>;

/**
 * A sheet's input, which tells gorhom that the keyboard is its own. gorhom's
 * `BottomSheetTextInput` writes the whole keyboard state back from JS on a
 * blur: with JS busy, the keyboard hides first and that copy shows it again,
 * so the content stays clipped where it was. Changed on the UI thread, nothing
 * comes between. (@gorhom/bottom-sheet 5.2.14; seen on a simulator)
 */
export const SheetTextInput = ({
  onFocus,
  onBlur,
  ...rest
}: React.ComponentProps<typeof GestureTextInput>) => {
  const { animatedKeyboardState } = useBottomSheetInternal();
  const heldAs = useRef<number | null>(null);

  // An input that leaves with the keyboard up sends no blur.
  useEffect(
    () => () => {
      if (heldAs.current === null) return;
      scheduleOnUI(releaseKeyboard, animatedKeyboardState, heldAs.current);
    },
    [animatedKeyboardState],
  );

  return (
    <GestureTextInput
      {...rest}
      onFocus={event => {
        heldAs.current = event.nativeEvent.target;
        scheduleOnUI(
          holdKeyboard,
          animatedKeyboardState,
          event.nativeEvent.target,
        );
        onFocus?.(event);
      }}
      onBlur={event => {
        heldAs.current = null;
        scheduleOnUI(
          releaseKeyboard,
          animatedKeyboardState,
          event.nativeEvent.target,
        );
        onBlur?.(event);
      }}
    />
  );
};
