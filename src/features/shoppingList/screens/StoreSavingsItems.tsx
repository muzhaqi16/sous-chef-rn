import React from 'react';
import { View } from 'react-native';
import type { StaticScreenProps } from '@react-navigation/native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation, type TranslateFn } from '#i18n';
import type { BadgeContent } from '#components/atoms/Badge';
import { StatusLine } from '#components/atoms/StatusLine';
import { Text } from '#components/atoms/Text';
import { Button } from '#components/molecules/Button';
import { ItemList } from '#components/organisms/ItemList';
import { SubScreen } from '#components/templates/SubScreen';
import { useDataState } from '#hooks/app/useDataState';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useScreenTransition } from '#hooks/performance/useScreenTransition';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import { rowType } from '#theme/foundations/type';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';
import { describeStoreOption } from '#utils/formatters/storeOption';
import {
  useStoreSavingsLines,
  type SavingsLine,
} from '#features/shoppingList/hooks/useListSavings';
import { useShopHere } from '#features/shoppingList/screens/useShopHere';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';

const badgeOf = (
  line: SavingsLine,
  t: TranslateFn<'shoppingList'>,
): BadgeContent | undefined => {
  switch (line.kind) {
    case 'similar':
      return { text: t('listSavings.similar'), variant: 'primary' };
    case 'estimated':
      return { text: t('listSavings.estimated') };
    case 'same':
    case 'none':
      return undefined;
  }
};

/** The list store's price for the line, and the gap where both are on the shelf. */
const comparisonOf = (
  line: SavingsLine,
  t: TranslateFn<'shoppingList'>,
): string | null => {
  if (!line.atListStore) return null;
  const there = t('listSavings.atListStore', { price: line.atListStore });
  if (!line.difference) return there;
  const gap =
    line.difference.kind === 'cheaper'
      ? t('listSavings.cheaperBy', { amount: line.difference.amount })
      : t('listSavings.dearerBy', { amount: line.difference.amount });
  return `${there} · ${gap}`;
};

/** A line's facts, one to a row line: the product, why it's estimated, the gap, its age. */
const detailsOf = (line: SavingsLine, t: TranslateFn<'shoppingList'>) => ({
  product: line.product,
  estimated: line.kind === 'estimated' ? t('listSavings.estimatedHint') : null,
  comparison: comparisonOf(line, t),
  lastSeen: line.lastSeen,
});

/**
 * One store's prices for the list's unbought lines, against the list's store,
 * from the answer "Could you save?" stored: it opens offline and asks nothing.
 * Its header names the stand-in a store's prices come from.
 */
export const StoreSavingsItems: React.FC<
  StaticScreenProps<{ listId: string; storeKey: string }>
> = ({ route }) => {
  useScreenTransition('StoreSavingsItems');
  const { listId, storeKey } = route.params;
  const { t } = useTranslation('shoppingList');
  const readingSystem = useReadingSystem();
  const { toShoppingListItemDetail } = useAppNavigation();
  const { store, loading, retry } = useStoreSavingsLines(listId, storeKey);
  const shopHere = useShopHere(listId, store?.option.choice.store ?? null);
  const state = useDataState({
    loading,
    error: undefined,
    hasResult: !!store,
    isEmpty: store?.lines.length === 0,
  });

  return (
    <SubScreen
      title={
        store
          ? describeStoreOption(store.option, t, readingSystem).title
          : t('listSavings.title')
      }
      scroll="list"
      gutter="none"
      // The list starts the page; its header takes the lead-in.
      leadIn={false}
      state={{
        value: state,
        onRetry: retry,
        empty: {
          icon: 'pricetag-outline',
          title: t('listSavings.notEnoughPrices'),
          action: shopHere
            ? {
                label: t('listSavings.shopHere'),
                onPress: shopHere,
                testID: shoppingListTestIDs.shopHere,
              }
            : undefined,
        },
      }}
      testID={shoppingListTestIDs.storeSavingsItemsScreen}
    >
      <ItemList
        items={(store?.lines ?? []).map(line => {
          const badge = badgeOf(line, t);
          const details = detailsOf(line, t);
          const price = line.price ?? t('listSavings.noPrice');
          const shown = Object.values(details).some(Boolean);
          return {
            id: line.lineId,
            title: line.name,
            subtitle: shown ? (
              <>
                {details.product ? (
                  <Text role={rowType.subtitle} numberOfLines={2}>
                    {details.product}
                  </Text>
                ) : null}
                {details.estimated ? (
                  <Text role={rowType.subtitle} numberOfLines={2}>
                    {details.estimated}
                  </Text>
                ) : null}
                {details.comparison ? (
                  <StatusLine
                    tone={
                      line.difference?.kind === 'cheaper' ? 'info' : 'neutral'
                    }
                  >
                    {details.comparison}
                  </StatusLine>
                ) : null}
                {details.lastSeen ? (
                  <Text role={rowType.subtitle} numberOfLines={1}>
                    {details.lastSeen}
                  </Text>
                ) : null}
              </>
            ) : (
              ''
            ),
            badge,
            imageUrl: line.photoUrl ?? undefined,
            rightElement: (
              <Text
                role={line.price ? 'bodyStrong' : 'caption'}
                tone={
                  line.kind === 'same' || line.kind === 'similar'
                    ? 'primary'
                    : 'secondary'
                }
              >
                {price}
              </Text>
            ),
            accessibilityLabel: accessibilityLabelOf(
              line.name,
              price,
              badge?.text,
              details.product,
              details.estimated,
              details.comparison,
              details.lastSeen,
            ),
          };
        })}
        onItemPress={itemId => {
          toShoppingListItemDetail({ listId, itemId });
        }}
        testIDPrefix={shoppingListTestIDs.storeSavingsLine}
        ListHeaderComponent={
          <View style={styles.header}>
            {store?.standIn ? (
              <Text role="caption" tone="secondary" style={styles.standIn}>
                {store.standIn}
              </Text>
            ) : null}
            {shopHere ? (
              <View style={styles.shopHere}>
                <Button
                  onPress={shopHere}
                  testID={shoppingListTestIDs.shopHere}
                >
                  {t('listSavings.shopHere')}
                </Button>
              </View>
            ) : null}
          </View>
        }
      />
    </SubScreen>
  );
};

const styles = StyleSheet.create(theme => ({
  // First in the list, so it carries the page's lead-in.
  header: {
    paddingTop: theme.layout.pageTop,
  },
  // Only what the header holds needs space above the rows: an empty one
  // leaves the lead-in alone.
  standIn: {
    paddingBottom: theme.spacing.sm,
  },
  shopHere: {
    paddingBottom: theme.layout.stackGap,
  },
}));
