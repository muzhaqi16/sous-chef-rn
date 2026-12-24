import React from 'react';
import { useTranslation } from '#i18n';
import type { StaticScreenProps } from '@react-navigation/native';
import type { ListRenderItemInfo } from '@shopify/flash-list';
import { usePantryUsageHistory } from '#features/pantry/hooks/usePantryUsageHistory';
import { PaginatedHistoryScreen } from '#components/templates/PaginatedHistoryScreen';
import { Text } from '#components/atoms/Text';
import { UsageHistoryRow } from '#features/pantry/components/UsageHistoryRow';
import type { UsageRecord } from '#features/pantry/types';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';

const keyExtractor = (item: UsageRecord) => item.id;
const getItemType = () => 'usage';

type RouteParams = {
  pantryItemId: string;
  itemName: string;
};

export const PantryUsageHistoryScreen: React.FC<
  StaticScreenProps<RouteParams>
> = ({ route }) => {
  const { t } = useTranslation('pantry');
  const { pantryItemId, itemName } = route.params;
  const {
    records,
    totalCount,
    state,
    loadMore,
    hasNextPage,
    isFetchingMore,
    retry,
  } = usePantryUsageHistory(pantryItemId);
  const readingSystem = useReadingSystem();
  const renderItem = ({ item }: ListRenderItemInfo<UsageRecord>) => (
    <UsageHistoryRow usage={item} readingSystem={readingSystem} />
  );

  return (
    <PaginatedHistoryScreen
      title={t('pantryItemDetail.usageHistory')}
      subtitle={itemName}
      items={records}
      state={state}
      onRetry={retry}
      onEndReached={loadMore}
      hasNextPage={hasNextPage}
      isFetchingMore={isFetchingMore}
      keyExtractor={keyExtractor}
      renderItem={renderItem}
      getItemType={getItemType}
      summary={
        <Text role="caption" tone="secondary">
          {t('pantryItemDetail.usage.totalEntries', { count: totalCount })}
        </Text>
      }
      emptyIcon="time-outline"
      emptyTitle={t('pantryItemDetail.usage.emptyTitle')}
      componentName="PantryUsageHistoryScreen"
    />
  );
};
