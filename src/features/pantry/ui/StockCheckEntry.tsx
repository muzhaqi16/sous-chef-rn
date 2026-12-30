import React from 'react';
import { useTranslation } from '#i18n';
import { ItemCard } from '#components/organisms/ItemCard';
import { IconButton } from '#components/atoms/IconButton';
import { RowGroup } from '#components/atoms/RowGroup';
import { pantryTestIDs } from '#features/pantry/testIDs';

/**
 * The way into a stock check: a row card like any entry that opens something
 * (Today's "Nothing planned"), in the list's own colours, with a close in sight
 * as it comes and goes. It heads the list it is about and scrolls away with it.
 * Whoever draws it holds the sheet it opens.
 */
export const StockCheckEntry: React.FC<{
  count: number;
  /** What the check asks, where a count of items would read as something else. */
  title?: string;
  /** What the check is for, where that is not the stock itself. */
  subtitle?: string;
  onPress: () => void;
  onNotNow: () => void;
}> = ({ count, title, subtitle, onPress, onNotNow }) => {
  const { t } = useTranslation('pantry');
  return (
    <RowGroup>
      <ItemCard
        id="stock-check"
        title={title ?? t('pantryScreen.stockCheckEntry', { count })}
        subtitle={subtitle ?? t('pantryScreen.stockCheckTitle')}
        onPress={onPress}
        trailingActions={
          <IconButton
            name="close"
            size="sm"
            tone="textSecondary"
            pulled="end"
            onPress={onNotNow}
            accessibilityLabel={t('labels.notNow')}
            testID={pantryTestIDs.stockCheckNotNow}
          />
        }
        testID={pantryTestIDs.stockCheckEntry}
      />
    </RowGroup>
  );
};
