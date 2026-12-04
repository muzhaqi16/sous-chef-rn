import React from 'react';
import { useTranslation } from '#i18n';
import type { StaticScreenProps } from '@react-navigation/native';
import type { ListRenderItemInfo } from '@shopify/flash-list';
import type { PantryItemBatchFragment } from '#entities/pantryItem/batches.generated';
import { BatchStatus } from '#graphql/generated/schemaTypes';
import { usePantryBatchHistory } from '#features/pantry/hooks/usePantryBatchHistory';
import { PaginatedHistoryScreen } from '#components/templates/PaginatedHistoryScreen';
import { Text } from '#components/atoms/Text';
import { BatchListItem } from '#features/pantry/components/BatchListItem';
import { useOpenPantryItemBatch } from '#features/pantry/hooks/mutations/useOpenPantryItemBatch';
import { useBatchWaste } from '#features/pantry/hooks/useBatchWaste';
import { BatchWasteSheet } from '#features/pantry/components/BatchWasteSheet';
import { usePantryPermissions } from '#features/pantry/hooks/usePantryPermissions';
import { HeldDataGate } from '#components/templates/HeldDataGate';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';

const keyExtractor = (item: PantryItemBatchFragment) => item.id;
// Every batch is held on the device: there is no next page, and no read to retry.
const nothingToAsk = () => undefined;
const getItemType = (item: PantryItemBatchFragment) =>
  item.status === BatchStatus.Active ? 'active' : 'inactive';

type RouteParams = {
  pantryItemId: string;
  itemName: string;
};

const PantryBatchHistoryScreenContent: React.FC<
  StaticScreenProps<RouteParams>
> = ({ route }) => {
  const { t } = useTranslation();
  const { pantryItemId, itemName } = route.params;
  const { openBatch } = useOpenPantryItemBatch();
  const { wastingBatchId, setWastingBatchId, confirmBatchWaste } =
    useBatchWaste();
  const permissions = usePantryPermissions();
  const { batches, activeCount } = usePantryBatchHistory(pantryItemId);

  const renderItem = ({
    item,
  }: ListRenderItemInfo<PantryItemBatchFragment>) => (
    <BatchListItem
      batch={item}
      onOpen={permissions.canEditItems ? openBatch : undefined}
      onWaste={permissions.canRemoveItems ? setWastingBatchId : undefined}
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
    </>
  );
};

export const PantryBatchHistoryScreen: typeof PantryBatchHistoryScreenContent =
  props => {
    const { t } = useTranslation();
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
