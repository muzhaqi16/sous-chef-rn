import { screen } from '@testing-library/react-native';

/**
 * A form field, by the label a user reads above it: its wrapper, which holds
 * the input and its error. A `FormInput` labels its input as well, after the
 * wrapper, so the first match is the wrapper.
 */
export function labelledField(label: string) {
  const [wrapper] = screen.getAllByLabelText(label);
  if (!wrapper) throw new Error(`no field labelled ${label}`);
  return wrapper;
}
