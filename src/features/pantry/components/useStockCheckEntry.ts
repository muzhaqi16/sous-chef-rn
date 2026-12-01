import { useState } from 'react';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { useToday } from '#hooks/app/useToday';
import { useStockCheck } from '../hooks/useStockCheck';
import { useStockCheckEntryStore } from '../store/stockCheckEntryStore';

/**
 * The pantry's way into a stock check: how many stacks the server holds worth
 * checking, and the sheet that checks them. Off with `pantryTrackingFoundation`.
 * Held by the list, not the entry, so a filter change never re-runs the read
 * and answering the last stack never closes the sheet under the person.
 * A saved round or Not now puts the entry away for the rest of the day: each
 * save brings the next stacks in doubt, so it would otherwise ask again at once.
 */
export function useStockCheckEntry() {
  const enabled = useFeatureFlag('pantryTrackingFoundation');
  const today = useToday();
  const putAwayOn = useStockCheckEntryStore(state => state.putAwayOn);
  const putAwayFor = useStockCheckEntryStore(state => state.putAwayFor);
  const offered = enabled && putAwayOn !== today;
  const { rows } = useStockCheck(offered);
  const [open, setOpen] = useState(false);
  const putAway = () => putAwayFor(today);
  return {
    /** Stacks worth checking; none while stock checks are off or put away. */
    count: offered ? rows.length : 0,
    openSheet: () => setOpen(true),
    notNow: putAway,
    /** The sheet's props, or null while stock checks are off. */
    sheet: enabled
      ? { visible: open, onDismiss: () => setOpen(false), onSaved: putAway }
      : null,
  };
}
