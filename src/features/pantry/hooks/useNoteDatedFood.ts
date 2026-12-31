import { useEffect } from 'react';
import { useSoonestDatedItem } from '#features/pantry/hooks/useSoonestDatedItem';
import {
  useActivationReached,
  useNoteActivationStep,
} from '#hooks/settings/useFeatureHint';

/** Notes a new account's first dated food, one half of its activation. */
export function useNoteDatedFood(
  pantryId: string | undefined,
  { skip }: { skip: boolean },
): void {
  const activationReached = useActivationReached();
  const noteActivationStep = useNoteActivationStep();
  const datedItemName = useSoonestDatedItem(pantryId, {
    skip: skip || activationReached,
  });
  useEffect(() => {
    if (datedItemName) noteActivationStep('datedFood');
  }, [datedItemName, noteActivationStep]);
}
