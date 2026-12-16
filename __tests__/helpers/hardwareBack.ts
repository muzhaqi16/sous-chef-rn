import { BackHandler } from 'react-native';
import { act } from '@testing-library/react-native';

type BackListener = Parameters<typeof BackHandler.addEventListener>[1];

/**
 * Android's hardware back for what subscribes from here on: `press()` calls the
 * listeners subscribed at the press, newest first, until one takes it, and says
 * whether one did. The file's `jest.restoreAllMocks()` takes the fake away.
 */
export function hardwareBack(): { press: () => boolean } {
  const listeners = new Set<BackListener>();
  jest
    .spyOn(BackHandler, 'addEventListener')
    .mockImplementation((_event, listener) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    });
  return {
    press: () => {
      let taken = false;
      act(() => {
        taken = [...listeners]
          .reverse()
          .some(listener =>
            listener({ type: 'hardwareBackPress', timeStamp: 0 }),
          );
      });
      return taken;
    },
  };
}
