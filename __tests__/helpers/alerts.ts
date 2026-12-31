import { act } from '@testing-library/react-native';
import { alertService } from '#services/alertService';

/** The last alert, as the user reads it: its title, body and buttons. */
export const lastAlert = () => {
  const call = jest.mocked(alertService.alert).mock.lastCall;
  if (!call) throw new Error('no alert was shown');
  const [title, body, buttons] = call;
  return { title, body, buttons };
};

/** Presses the destructive button of the last alert. */
export const confirmAlert = () => {
  const button = lastAlert().buttons?.find(b => b.style === 'destructive');
  if (!button?.onPress)
    throw new Error('the alert offers no destructive button');
  act(() => button.onPress?.());
};
