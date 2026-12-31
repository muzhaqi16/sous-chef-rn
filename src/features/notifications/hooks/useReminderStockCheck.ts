import { useState } from 'react';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';

/**
 * The stock check a reminder opens on the stacks it names, which it keeps
 * while the check closes; null with `pantryTrackingFoundation` off. It starts
 * open on `initialStacks`, when there are any.
 */
export function useReminderStockCheck(initialStacks: readonly string[]) {
  const enabled = useFeatureFlag('pantryTrackingFoundation');
  const [stacks, setStacks] = useState(initialStacks);
  const [open, setOpen] = useState(initialStacks.length > 0);
  if (!enabled) return null;
  return {
    openOn: (pantryItemIds: readonly string[]) => {
      setStacks(pantryItemIds);
      setOpen(true);
    },
    sheet: {
      visible: open,
      pantryItemIds: stacks,
      onDismiss: () => setOpen(false),
    },
  };
}
