import React from 'react';
import { useTranslation } from '#i18n';
import { DetailSection } from '#components/molecules/DetailSection';
import { currentReading } from '#domain/measure';
import { hasNutritionData } from '#domain/nutrition';
import type { PantryItemDetail } from '#entities/pantryItem/domain/pantryItemDetail';
import { NutritionSummary } from '#features/catalog/ui/NutritionSummary';
import { BatchSection } from '#features/pantry/components/BatchSection';
import { PantryDetailInfo } from '#features/pantry/components/PantryDetailInfo';
import { PantryUsageHistory } from '#features/pantry/components/PantryUsageHistory';
import type { UsePantryItemDetailActionsResult } from '#features/pantry/hooks/usePantryItemDetailActions';
import { formatPackageBreakdownFull } from '#features/pantry/hooks/usePantryItemTransformation';
import type { PantryItemDetailData } from '#features/pantry/screens/usePantryItemDetailData';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import { formatNetWeightDisplay, formatReading } from '#utils/formatQuantity';

interface PantryItemInfoSectionsProps {
  itemId: string;
  item: PantryItemDetail;
  quantityText: string | null;
  data: Pick<
    PantryItemDetailData,
    'batches' | 'batchPricing' | 'batchTotalCount' | 'recentUsage'
  >;
  actions: UsePantryItemDetailActionsResult;
  canEdit: boolean;
}

/** Nutrition, the item's details, its batches and how it has been used. */
export const PantryItemInfoSections: React.FC<PantryItemInfoSectionsProps> = ({
  itemId,
  item,
  quantityText,
  data: { batches, batchPricing, batchTotalCount, recentUsage },
  actions,
  canEdit,
}) => {
  const { t } = useTranslation();
  const { toNutritionScreen, toPantryBatchHistory, toPantryUsageHistory } =
    useAppNavigation();
  const readingSystem = useReadingSystem();
  // A use taken from one batch is part of the tracking capability.
  const batchUse = useFeatureFlag('pantryTrackingFoundation');

  const { nutrition } = item.catalogItem;
  const nutritionFacts = nutrition?.facts ?? null;
  // A concept's typical values, titled as such and making no health claim.
  const typicalOf = nutrition?.typicalOf ?? null;

  // Each weight reads in the user's unit system while its Measure still
  // describes the stored figure; after a local edit, as stored until the
  // server answers with new readings.
  const packageSizeReading = currentReading(
    item.packageSize,
    { value: item.netWeight, unitId: item.netWeightUnit?.id },
    readingSystem,
  );
  const netWeightText = packageSizeReading
    ? formatReading(packageSizeReading)
    : formatNetWeightDisplay(item.netWeight, item.netWeightUnit);

  const activeBatches = batches.filter(batch => batch.status === 'ACTIVE');
  const [soleBatch] = activeBatches;
  const soleWeighedBatchId =
    activeBatches.length === 1 && soleBatch?.netWeight != null
      ? soleBatch.id
      : null;

  return (
    <>
      {hasNutritionData(nutritionFacts) && (
        <DetailSection
          title={
            typicalOf
              ? t('labels.typicalFor', { concept: typicalOf })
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
          brandName={item.brandName}
          quantityText={quantityText}
          netWeightText={netWeightText}
          packageBreakdownText={formatPackageBreakdownFull(
            item.packageBreakdown,
            t,
            readingSystem,
          )}
          shelfLifeDays={item.catalogItem.shelfLifeDays}
          shelfLifeOpenedDays={item.catalogItem.shelfLifeOpenedDays}
          onCorrectPackageSize={
            soleWeighedBatchId && canEdit
              ? () => actions.setCorrectingBatchId(soleWeighedBatchId)
              : undefined
          }
          pricing={batchPricing}
        />
      </DetailSection>

      {batches.length > 1 && (
        <DetailSection flush>
          <BatchSection
            batches={batches}
            totalCount={batchTotalCount}
            onViewAll={() =>
              toPantryBatchHistory({
                pantryItemId: itemId,
                itemName: item.name,
              })
            }
            onUse={batchUse && canEdit ? actions.setUsingBatchId : undefined}
            onWaste={actions.setWastingBatchId}
            onCorrectSize={canEdit ? actions.setCorrectingBatchId : undefined}
          />
        </DetailSection>
      )}

      {!!recentUsage && recentUsage.edges.length > 0 && (
        <PantryUsageHistory
          usageRecords={recentUsage.edges}
          totalCount={recentUsage.totalCount ?? undefined}
          onViewAll={() =>
            toPantryUsageHistory({
              pantryItemId: itemId,
              itemName: item.name,
            })
          }
        />
      )}
    </>
  );
};
