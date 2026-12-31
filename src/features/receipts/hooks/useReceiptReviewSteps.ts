import { useEffect, useEffectEvent, useRef } from 'react';
import { useTranslation } from '#i18n';
import { Telemetry } from '#services/telemetry';
import { toastService } from '#services/toastService';
import { addedMessage, addLabel, reviewProgress } from '../utils/reviewSteps';
import type { ReceiptReview } from './useReceiptReview';

interface ReviewExits {
  /** The review added this many items to the pantry. */
  onAdded?: (count: number) => void;
  /** The review is done with nothing left to add. */
  onLeave: () => void;
}

/** Adding a review's lines, what that says, and when the review is over. */
export function useReceiptReviewSteps(
  {
    rows,
    matchState,
    pantryName,
    pendingCount,
    recordedCount,
    addChosen,
    finish,
  }: ReceiptReview,
  { onAdded, onLeave }: ReviewExits,
) {
  const { t } = useTranslation('receipts');
  const { hasAdded, openCount, isUndecided, canFinish } = reviewProgress(
    rows,
    pendingCount,
    matchState === 'failed',
  );

  // The draft is cleared once the screen has gone: cleared first, the review
  // shows its "no items" state while it slides away. Once, however often the
  // draft changes while it is open.
  const applied = useRef(false);
  const reach = useEffectEvent(() => {
    Telemetry.trackEvent('receipt_review_reached', { lines: rows.length });
  });
  const close = useEffectEvent(() => {
    if (applied.current) finish();
    else if (!hasAdded) {
      Telemetry.trackEvent('receipt_review_left', { lines: rows.length });
    }
  });
  useEffect(() => {
    reach();
    return () => close();
  }, []);

  const leave = () => {
    applied.current = true;
    onLeave();
  };

  // The check-in runs on without the review: its lines are in the pantry now.
  const add = async () => {
    const { sent, recorded, held, learned, stocked } = await addChosen();
    if (sent > 0) {
      toastService.success(
        addedMessage(sent - recorded, recorded, pantryName, t),
      );
    }
    // Counted once answered: a refused line is back to add, and adds again.
    void stocked.then(count => {
      if (count > 0) onAdded?.(count);
    });
    // An info toast queues behind the items' success toast; its Undo outlives
    // this screen, which the review leaves at once.
    void learned.then(newStore => {
      if (!newStore) return;
      toastService.info(
        t('receipts.review.storeLearned', { store: newStore.name }),
        {
          action: {
            label: t('labels.undo'),
            onPress: () => {
              void newStore.undo();
            },
          },
        },
      );
    });
    // A line that still lacks something keeps the review, saying which.
    if (held > 0 || isUndecided) return;
    leave();
  };

  return {
    add,
    addLabel: addLabel(pendingCount, recordedCount, t),
    leave,
    /** The way out once something went in; null while lines are left to add. */
    finishLabel: !canFinish
      ? null
      : openCount > 0
      ? t('receipts.review.finishOpen', { count: openCount })
      : t('labels.done'),
  };
}
