import { useState } from 'react';
import { useTranslation } from '#i18n';
import type { PickedPurchase } from '../domain/earlierPurchase';
import { useEarlierPurchases } from './useEarlierPurchases';

interface EarlierPurchasePickOptions {
  /** The product the line names. */
  itemId: string | null;
  /** The purchase the form holds; null is a purchase of its own. */
  pickedId: string | null;
  /** The purchase the line was saved with. */
  saved: PickedPurchase | undefined;
  /** The form was edited. */
  isDirty: boolean;
}

/**
 * The earlier purchase a line may be the receipt for. Offered, never picked for
 * the person: a similar purchase may be another one.
 */
export function useEarlierPurchasePick({
  itemId,
  pickedId,
  saved,
  isDirty,
}: EarlierPurchasePickOptions) {
  const { t } = useTranslation('receipts');
  const { purchases, state } = useEarlierPurchases(itemId);
  // The purchase picked as the person saw it: it follows the read while the
  // form is untouched, and stays as it read at the first edit.
  const [seenPick, setSeenPick] = useState<PickedPurchase | null>(null);
  const shown = purchases.find(purchase => purchase.id === pickedId);
  const shownPick = shown
    ? { id: shown.id, seen: shown.seen }
    : saved?.id === pickedId
    ? saved
    : null;
  if (isDirty && seenPick === null && shownPick) setSeenPick(shownPick);

  const options: { id: string | null; label: string }[] = [
    { id: null, label: t('receipts.review.newPurchase') },
    ...purchases.map(purchase => ({
      id: purchase.id,
      label: t('receipts.review.earlierPurchase', {
        amount: purchase.amount,
        date: purchase.boughtOn,
      }),
    })),
    // Saved with the line, and not among those read now.
    ...(pickedId !== null && !shown
      ? [{ id: pickedId, label: t('receipts.review.earlierPicked') }]
      : []),
  ];

  // Said, never left blank: no earlier purchase offered reads as none made.
  const note =
    state === 'loading'
      ? t('receipts.review.earlierLoading')
      : state === 'offline'
      ? t('receipts.review.earlierOffline')
      : state === 'error'
      ? t('receipts.review.earlierFailed')
      : null;

  return {
    options,
    note,
    /** The purchase picked, at the version the person saw. */
    picked: seenPick?.id === pickedId ? seenPick : shownPick,
    /** Holds the pick as offered now; null drops it. False when it isn't offered. */
    see: (id: string | null): boolean => {
      const chosen = purchases.find(purchase => purchase.id === id);
      if (id !== null && !chosen) return false;
      setSeenPick(chosen ? { id: chosen.id, seen: chosen.seen } : null);
      return true;
    },
  };
}
