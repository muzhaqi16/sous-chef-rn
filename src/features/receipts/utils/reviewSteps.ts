import type { TranslateFn } from '#i18n';
import type { ReceiptReviewRow } from '../hooks/useReceiptReview';

/** A line sent already: in the pantry, or on its way there. */
export const isLineIn = ({ status }: ReceiptReviewRow): boolean =>
  status === 'added' || status === 'queued';

/** Where a review stands, and whether it may be finished as it is. */
export function reviewProgress(
  rows: readonly ReceiptReviewRow[],
  pendingCount: number,
  matchFailed: boolean,
) {
  const waiting = rows.filter(row => row.status === 'pending').length;
  const unmatched = rows.filter(row => row.status === 'unmatched').length;
  const hasAdded = rows.some(isLineIn);
  return {
    hasAdded,
    /** Lines nobody has decided on, a match that could not run among them. */
    openCount: unmatched + (matchFailed ? waiting : 0),
    /**
     * A line waiting for its match, to add once matched, or with no product,
     * which only the person may let go, keeps the review open after an add.
     */
    isUndecided: waiting + unmatched > 0,
    // Offered once something went in: before that, nothing would be finished.
    canFinish: hasAdded && pendingCount === 0 && (matchFailed || waiting === 0),
  };
}

/** The add button: how many go into the pantry, and how many are only recorded. */
export function addLabel(
  pendingCount: number,
  recordedCount: number,
  t: TranslateFn<'receipts'>,
): string {
  if (pendingCount === 0) return t('receipts.review.addNone');
  if (recordedCount === 0) {
    return t('receipts.review.add', { count: pendingCount });
  }
  return recordedCount === pendingCount
    ? t('receipts.review.recordOnly', { count: recordedCount })
    : t('receipts.review.addMixed', {
        count: pendingCount - recordedCount,
        recorded: recordedCount,
      });
}

/** What an add did: `count` lines into the pantry, `recorded` that stock nothing. */
export function addedMessage(
  count: number,
  recorded: number,
  pantryName: string | null,
  t: TranslateFn<'receipts'>,
): string {
  if (count === 0) {
    return t('receipts.review.recordedOnly', { count: recorded });
  }
  if (recorded === 0) {
    return pantryName
      ? t('receipts.review.addedTo', { count, pantry: pantryName })
      : t('receipts.review.addedCount', { count });
  }
  return pantryName
    ? t('receipts.review.addedToMixed', { count, pantry: pantryName, recorded })
    : t('receipts.review.addedCountMixed', { count, recorded });
}
