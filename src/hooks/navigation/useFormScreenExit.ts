import { useRef } from 'react';
import { confirmDiscardChanges } from '#services/destructiveConfirm';
import { useAppNavigation } from './useAppNavigation';

/** What `FormScreen` guards: whether leaving drops input, and who says it may. */
export interface UnsavedChanges {
  hasInput: boolean;
  /** Runs `leave` at once after a landed save, else once the person agrees. */
  confirm: (leave: () => void) => void;
}

/**
 * A full-screen form's way out: `unsavedChanges` for `FormScreen`'s guard, and
 * `leave` for a landed save. The guard stays up as the form leaves: lifting it
 * changes the header of a screen being removed, which crashes Android.
 * (react-native-screens 4.31.0; seen on an emulator)
 */
export const useFormScreenExit = (hasInput: boolean) => {
  const { goBack } = useAppNavigation();
  const saved = useRef(false);
  const unsavedChanges: UnsavedChanges = {
    hasInput,
    confirm: leave => {
      if (saved.current) leave();
      else confirmDiscardChanges(leave);
    },
  };
  return {
    unsavedChanges,
    leave: () => {
      saved.current = true;
      goBack();
    },
  };
};
