import type React from 'react';
import { StockCheckEntry } from '#features/pantry/ui/StockCheckEntry';
import { StockCheckSheet } from '#features/pantry/ui/StockCheckSheet';
import { useTranslation } from '#i18n';
import { useReceiptOldFood } from '../hooks/useReceiptOldFood';
import type { ReceiptReview } from '../hooks/useReceiptReview';

interface ReceiptOldFoodProps {
  review: ReceiptReview;
  children: (card: React.ReactElement | null) => React.ReactNode;
}

/**
 * Hands its children the card that asks whether the old food is gone, or null.
 * The sheet is held here: answering the last food takes the card away, and
 * never closes the sheet under the person.
 */
export const ReceiptOldFood: React.FC<ReceiptOldFoodProps> = ({
  review,
  children,
}) => {
  const { t } = useTranslation('receipts');
  const { count, names, open, close, sheet } = useReceiptOldFood(review);
  const [first] = names;
  return (
    <>
      {children(
        count > 0 ? (
          <StockCheckEntry
            count={count}
            title={t('receipts.review.oldFoodTitle', { count })}
            // One line: a second name leaves no room for how many more.
            subtitle={
              names.length > 2
                ? t('receipts.review.oldFoodAndMore', {
                    name: first,
                    count: names.length - 1,
                  })
                : names.join(', ')
            }
            onPress={open}
            onNotNow={close}
          />
        ) : null,
      )}
      {sheet ? <StockCheckSheet {...sheet} /> : null}
    </>
  );
};
