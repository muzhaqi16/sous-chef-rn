import React from 'react';
import { useTranslation } from '#i18n';
import type { StaticScreenProps } from '@react-navigation/native';
import type { ListRenderItemInfo } from '@shopify/flash-list';
import type { PantryItemBatch } from '#entities/pantryItem/domain/pantryItem';
import { usePantryItem } from '#entities/pantryItem/pantryItemData';
import { usePantryBatchHistory } from '#features/pantry/hooks/usePantryBatchHistory';
import { PaginatedHistoryScreen } from '#components/templates/PaginatedHistoryScreen';
import { Text } from '#components/atoms/Text';
import { BatchListItem } from '#features/pantry/components/BatchListItem';
import { OpenedCountSheet } from '#features/pantry/components/modals/OpenedCountSheet';
import { useBatchOpening } from '#features/pantry/hooks/useBatchOpening';
import { useBatchWaste } from '#features/pantry/hooks/useBatchWaste';
import { BatchWasteSheet } from '#features/pantry/components/BatchWasteSheet';
import { usePantryPermissions } from '#features/pantry/hooks/usePantryPermissions';
import { HeldDataGate } from '#components/templates/HeldDataGate';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';

const keyExtractor = (item: PantryItemBatch) => item.id;
// Every batch is held on the device: there is no next page, and no read to retry.
const nothingToAsk = () => undefined;
const getItemType = (item: PantryItemBatch) =>
  item.status === 'ACTIVE' ? 'active' : 'inactive';

type RouteParams = {
  pantryItemId: string;
  itemName: string;
};

const PantryBatchHistoryScreenContent: React.FC<
  StaticScreenProps<RouteParams>
> = ({ route }) => {
  const { t } = useTranslation('pantry');
  const { pantryItemId, itemName } = route.params;
  const { openToday, openingBatchId, setOpeningBatchId, openBatch } =
    useBatchOpening(pantryItemId);
  const { wastingBatchId, setWastingBatchId, confirmBatchWaste } =
    useBatchWaste();
  const stack = usePantryItem(pantryItemId);
  const permissions = usePantryPermissions(stack?.pantryId);
  const { batches, activeCount } = usePantryBatchHistory(pantryItemId);

  const renderItem = ({ item }: ListRenderItemInfo<PantryItemBatch>) => (
    <BatchListItem
      batch={item}
      onOpen={permissions.canEditItems ? openToday : undefined}
      onWaste={permissions.canEditItems ? setWastingBatchId : undefined}
    />
  );

  return (
    <>
      <PaginatedHistoryScreen
        title={t('pantryItemDetail.batch.historyTitle')}
        subtitle={itemName}
        items={batches}
        state={batches.length > 0 ? 'ready' : 'empty'}
        onRetry={nothingToAsk}
        onEndReached={nothingToAsk}
        hasNextPage={false}
        isFetchingMore={false}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        getItemType={getItemType}
        summary={
          <Text role="caption" tone="secondary">
            {t('pantryItemDetail.batch.historySummary', {
              active: activeCount,
              total: batches.length,
              count: activeCount,
            })}
          </Text>
        }
        emptyIcon="layers-outline"
        emptyTitle={t('pantryItemDetail.batch.emptyTitle')}
        componentName="PantryBatchHistoryScreen"
      />
      <BatchWasteSheet
        pantryItemId={pantryItemId}
        batches={batches}
        wastingBatchId={wastingBatchId}
        onClose={() => setWastingBatchId(null)}
        onConfirm={confirmBatchWaste}
      />
      <OpenedCountSheet
        pantryItemId={pantryItemId}
        batchId={openingBatchId}
        onClose={() => setOpeningBatchId(null)}
        onConfirm={openBatch}
      />
    </>
  );
};

export const PantryBatchHistoryScreen: typeof PantryBatchHistoryScreenContent =
  props => {
    const { t } = useTranslation('pantry');
    const { goBack } = useAppNavigation();
    return (
      <HeldDataGate
        header={{
          title: t('pantryItemDetail.batch.historyTitle'),
          back: goBack,
        }}
      >
        <PantryBatchHistoryScreenContent {...props} />
      </HeldDataGate>
    );
  };
