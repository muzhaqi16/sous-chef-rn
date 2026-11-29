import { useState } from 'react';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { useStockCheck } from '../hooks/useStockCheck';
import { useStockCheckEntryStore } from '../store/stockCheckEntryStore';

/**
 * Whether the check holds a stack the last Not now did not put away.
 * @internal Test seam.
 */
export const holdsSomethingNew = (
  rows: readonly { id: string }[],
  putAway: readonly string[],
): boolean => rows.some(row => !putAway.includes(row.id));

/**
 * The pantry's way into a stock check: how many stacks the server holds worth
 * checking, and the sheet that checks them. Off with `pantryTrackingFoundation`.
 * Held by the screen, not the banner, so a filter change never re-runs the read
 * and answering the last stack never closes the sheet under the person.
 * Not now puts the entry away until a stack joins the check that was not in it.
 */
export function useStockCheckEntry() {
  const enabled = useFeatureFlag('pantryTrackingFoundation');
  const { rows } = useStockCheck(enabled);
  const putAway = useStockCheckEntryStore(state => state.putAway);
  const putAwayNow = useStockCheckEntryStore(state => state.putAwayNow);
  const [open, setOpen] = useState(false);
  const somethingNew = holdsSomethingNew(rows, putAway);
  return {
    /** Stacks worth checking; none while stock checks are off or put away. */
    count: enabled && somethingNew ? rows.length : 0,
    openSheet: () => setOpen(true),
    notNow: () => putAwayNow(rows.map(row => row.id)),
    /** The sheet's props, or null while stock checks are off. */
    sheet: enabled ? { visible: open, onDismiss: () => setOpen(false) } : null,
  };
}
