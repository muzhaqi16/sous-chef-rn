import { TextInput } from 'react-native';
import { isRecord } from '#utils/isRecord';

/**
 * The inputs focused so far, in order, by what tells them apart: a failed
 * match prints these, never a whole input. React Native's mock gives every
 * `TextInput` one shared `focus`, called on the input it focuses.
 */
export const focusedInputs = () =>
  jest.mocked(TextInput.prototype.focus).mock.contexts.map((input: unknown) => {
    const props: unknown = isRecord(input) ? input.props : undefined;
    return isRecord(props)
      ? { testID: props.testID, placeholder: props.placeholder }
      : null;
  });
