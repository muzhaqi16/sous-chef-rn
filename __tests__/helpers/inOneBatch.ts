import { act } from '@testing-library/react-native';

/** Runs events with no render between them, as a press outrunning the last keystroke. */
export async function inOneBatch(events: () => void): Promise<void> {
  await act(async () => {
    events();
  });
}
