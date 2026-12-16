import { useState } from 'react';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';

/**
 * The stock check a reminder opens on the stacks it names, which it keeps
 * while the check closes; null with `pantryTrackingFoundation` off.
 */
export function useReminderStockCheck() {
  const enabled = useFeatureFlag('pantryTrackingFoundation');
  const [stacks, setStacks] = useState<readonly string[]>([]);
  const [open, setOpen] = useState(false);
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
