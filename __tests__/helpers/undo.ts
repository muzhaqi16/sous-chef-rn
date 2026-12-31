import { act } from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { toastService } from '#services/toastService';

/** Taps Undo on the last success message, and lets what it starts settle. */
export async function tapUndo() {
  const action = jest.mocked(toastService.success).mock.lastCall?.[1]?.action;
  if (action?.label !== translateIn('common')('labels.undo')) {
    throw new Error('the last message offers no Undo');
  }
  await act(async () => action.onPress());
}
