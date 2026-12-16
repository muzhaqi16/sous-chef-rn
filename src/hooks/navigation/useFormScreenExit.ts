import { useEffect, useEffectEvent, useState } from 'react';
import { useAppNavigation } from './useAppNavigation';

/**
 * A full-screen form's way out: `unsavedChanges` for `FormScreen`'s guard, and
 * `leave` for a landed save. It goes back from an Effect, as `usePreventRemove`
 * lifts the guard at commit and a `goBack` in the save handler would meet it.
 * (@react-navigation/core 8.0.0-alpha.41)
 */
export const useFormScreenExit = (hasInput: boolean) => {
  const { goBack } = useAppNavigation();
  const [saved, setSaved] = useState(false);
  const goBackNow = useEffectEvent(() => goBack());
  useEffect(() => {
    if (saved) goBackNow();
  }, [saved]);
  return {
    unsavedChanges: hasInput && !saved,
    leave: () => setSaved(true),
  };
};
