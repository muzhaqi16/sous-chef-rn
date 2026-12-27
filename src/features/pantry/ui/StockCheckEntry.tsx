import React from 'react';
import { useTranslation } from '#i18n';
import { ItemCard } from '#components/organisms/ItemCard';
import { Icon } from '#components/atoms/Icon';
import { RowGroup } from '#components/atoms/RowGroup';
import { pantryTestIDs } from '#features/pantry/testIDs';

/**
 * The way into a stock check: a row card like any entry that opens something
 * (Today's "Nothing planned"), in the list's own colours, with a settings
 * row's disclosure chevron so it reads as an entry, not an item. It heads the
 * list it is about and scrolls away with it, and swipes to Not now like a
 * row's own actions. Whoever draws it holds the sheet it opens.
 */
export const StockCheckEntry: React.FC<{
  count: number;
  /** What the check is for, where that is not the stock itself. */
  subtitle?: string;
  onPress: () => void;
  onNotNow: () => void;
}> = ({ count, subtitle, onPress, onNotNow }) => {
  const { t } = useTranslation('pantry');
  return (
    <RowGroup>
      <ItemCard
        id="stock-check"
        title={t('pantryScreen.stockCheckEntry', { count })}
        subtitle={subtitle ?? t('pantryScreen.stockCheckTitle')}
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
