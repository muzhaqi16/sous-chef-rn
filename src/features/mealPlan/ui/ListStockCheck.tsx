import type React from 'react';
import { useListStockCheck } from '#features/mealPlan/hooks/useListStockCheck';
import { StockCheckEntry } from '#features/pantry/ui/StockCheckEntry';
import { StockCheckSheet } from '#features/pantry/ui/StockCheckSheet';
import { useTranslation } from '#i18n';

interface ListStockCheckProps {
  listId: string | null;
  /** The list's lines still to buy. */
  toBuyIds: readonly string[];
  /** Nothing covers the list, so an offer on it is seen. */
  inView: boolean;
  children: (card: React.ReactElement | null) => React.ReactNode;
}

/**
 * Hands its children the card that offers to check the food a made list may
 * not need, or null. The sheet is held here: answering the last food takes the
 * card away, and never closes the sheet under the person.
 */
export const ListStockCheck: React.FC<ListStockCheckProps> = ({
  children,
  ...list
}) => {
  const { t } = useTranslation('mealPlan');
  const { count, open, notNow, sheet } = useListStockCheck(list);
  return (
    <>
      {children(
        count > 0 ? (
          <StockCheckEntry
            count={count}
            subtitle={t('generateShoppingList.mayBeAtHome')}
            onPress={open}
            onNotNow={notNow}
          />
        ) : null,
      )}
      {sheet ? <StockCheckSheet {...sheet} /> : null}
    </>
  );
};
