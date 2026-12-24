import React from 'react';
import { useTranslation } from '#i18n';
import { ItemCard } from '#components/organisms/ItemCard';
import { Icon } from '#components/atoms/Icon';
import { RowGroup } from '#components/atoms/RowGroup';
import { pantryTestIDs } from '../testIDs';

/**
 * The way into a stock check: a row card like any entry that opens something
 * (Today's "Nothing planned"), in the list's own colours, with a settings
 * row's disclosure chevron so it reads as an entry, not a pantry item. It
 * heads the list it is about and scrolls away with it, and swipes to Not now
 * like a row's own actions; `useStockCheckEntry` holds the count, the sheet
 * it opens and what Not now puts away.
 */
export const StockCheckEntry: React.FC<{
  count: number;
  onPress: () => void;
  onNotNow: () => void;
}> = ({ count, onPress, onNotNow }) => {
  const { t } = useTranslation('pantry');
  return (
    <RowGroup>
      <ItemCard
        id="stock-check"
        title={t('pantryScreen.stockCheckEntry', { count })}
        subtitle={t('pantryScreen.stockCheckTitle')}
        onPress={onPress}
        rightElement={
          <Icon name="chevron-forward" size="sm" tone="textSecondary" />
        }
        rightActions={[
          {
            key: 'notNow',
            icon: 'eye-off-outline',
            label: t('labels.notNow'),
            onPress: onNotNow,
            testID: pantryTestIDs.stockCheckNotNow,
          },
        ]}
        testID={pantryTestIDs.stockCheckEntry}
      />
    </RowGroup>
  );
};
