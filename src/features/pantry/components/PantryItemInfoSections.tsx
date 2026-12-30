import React from 'react';
import { useTranslation } from '#i18n';
import { DetailSection } from '#components/molecules/DetailSection';
import { hasNutritionData } from '#domain/nutrition';
import {
  activeInUseOrder,
  solePackage,
} from '#entities/pantryItem/domain/packages';
import type { PantryItemDetail } from '#entities/pantryItem/domain/pantryItemDetail';
import { NutritionSummary } from '#features/catalog/ui/NutritionSummary';
import { BatchSection } from '#features/pantry/components/BatchSection';
import { PantryDetailInfo } from '#features/pantry/components/PantryDetailInfo';
import { PantryUsageHistory } from '#features/pantry/components/PantryUsageHistory';
import { useBatchUse } from '#features/pantry/hooks/useBatchUse';
import type { UsePantryItemDetailActionsResult } from '#features/pantry/hooks/usePantryItemDetailActions';
import { formatPackageBreakdownFull } from '#features/pantry/hooks/usePantryItemTransformation';
import type { PantryItemDetailData } from '#features/pantry/screens/usePantryItemDetailData';
import {
  ownPackageSizeText,
  packageSizeText,
} from '#features/pantry/utils/packageSizeText';
import { useTypicalForLabel } from '#hooks/settings/useTypicalForLabel';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';

interface PantryItemInfoSectionsProps {
  itemId: string;
  item: PantryItemDetail;
  stockedAt: string | null;
  data: Pick<
    PantryItemDetailData,
    'batches' | 'batchPricing' | 'batchTotalCount' | 'history'
  >;
  actions: UsePantryItemDetailActionsResult;
  canEdit: boolean;
}

/** Nutrition, the item's details, the parts its stock came in and its history. */
export const PantryItemInfoSections: React.FC<PantryItemInfoSectionsProps> = ({
  itemId,
  item,
  stockedAt,
  data: { batches, batchPricing, batchTotalCount, history },
  actions,
  canEdit,
}) => {
  const { t } = useTranslation('pantry');
  const typicalForLabel = useTypicalForLabel();
  const { toNutritionScreen, toPantryBatchHistory, toPantryUsageHistory } =
    useAppNavigation();
  const readingSystem = useReadingSystem();
  const onUseBatch = useBatchUse(actions.setUsingBatchId);

  const { nutrition } = item.catalogItem;
  const nutritionFacts = nutrition?.facts ?? null;
  // A concept's typical values, titled as such and making no health claim.
  const typicalOf = nutrition?.typicalOf ?? null;

  return (
    <>
      {hasNutritionData(nutritionFacts) && (
        <DetailSection
          title={
            typicalOf
              ? typicalForLabel(typicalOf)
              : t('pantryItemDetail.nutrition')
          }
        >
          <NutritionSummary
            nutritionFacts={nutritionFacts}
            showHighlights={!typicalOf}
            onPress={() =>
              toNutritionScreen({
                itemId: item.id,
                itemName: item.name,
                nutritionFacts,
                typicalOf,
              })
            }
          />
        </DetailSection>
      )}

      <DetailSection dividedRows>
        <PantryDetailInfo
          item={item}
          stockedAt={stockedAt}
          brandName={item.brandName}
          // The catalog's package has a row of its own, with its count.
          packageSizeText={packageSizeText(
            item,
            readingSystem,
            item.packageBreakdown?.contentQuantity,
          )}
          heldPackageSizeText={ownPackageSizeText(
            item,
            solePackage(batches),
            readingSystem,
          )}
          packageBreakdownText={formatPackageBreakdownFull(
            item.packageBreakdown,
            t,
            readingSystem,
          )}
          shelfLifeDays={item.catalogItem.shelfLifeDays}
          shelfLifeOpenedDays={item.catalogItem.shelfLifeOpenedDays}
          pricing={batchPricing}
        />
      </DetailSection>

      {activeInUseOrder(batches).length > 1 && (
        <BatchSection
          batches={batches}
          totalCount={batchTotalCount}
          onSeeAll={() =>
            toPantryBatchHistory({
              pantryItemId: itemId,
              itemName: item.name,
            })
          }
          onUse={canEdit ? onUseBatch : undefined}
          onOpen={canEdit ? actions.handleOpenedToday : undefined}
          onWaste={canEdit ? actions.setWastingBatchId : undefined}
          onCorrectSize={canEdit ? actions.setCorrectingBatchId : undefined}
        />
      )}

      <PantryUsageHistory
        records={history.records}
        totalCount={history.totalCount}
        readingSystem={readingSystem}
        onSeeAll={() =>
          toPantryUsageHistory({
            pantryItemId: itemId,
            itemName: item.name,
          })
        }
      />
    </>
  );
};
