import type { TextInputInstance, TextInputProps } from 'react-native';
import { TextInput } from 'react-native-gesture-handler';
import { useSheetKeyboard } from '#hooks/ui/useSheetKeyboard';

// RNGH's input, as gorhom's own is; the strict React Native types read its ref
// as a component's, where it hands back RN's input.
const GestureTextInput = TextInput as React.FC<
  TextInputProps & { ref?: React.Ref<TextInputInstance> }
>;

/**
 * A sheet's input, which tells gorhom that the keyboard is its own. gorhom's
 * `BottomSheetTextInput` writes the whole keyboard state back from JS on a
 * blur: with JS busy, the keyboard hides first and that copy shows it again,
 * so the content stays clipped where it was. (@gorhom/bottom-sheet 5.2.14;
 * seen on a simulator)
 */
export const SheetTextInput = ({
  onFocus,
  onBlur,
  ...rest
}: React.ComponentProps<typeof GestureTextInput>) => {
  const keyboard = useSheetKeyboard();

  return (
    <GestureTextInput
      {...rest}
      onFocus={event => {
        keyboard.hold(event.nativeEvent.target);
        onFocus?.(event);
      }}
      onBlur={event => {
        keyboard.release(event.nativeEvent.target);
        onBlur?.(event);
      }}
    />
  );
};
