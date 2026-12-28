import { useState } from 'react';
import { useTranslation } from '#i18n';
import type { SettleStatus } from '#apollo/utils/settleMutation';
import type { StatedWaste } from '#features/pantry/types';
import { useRecordPantryUsage } from '#features/pantry/hooks/mutations/useRecordPantryUsage';
import {
  useWastePantryItemBatch,
  type WastedBatch,
} from '#features/pantry/hooks/mutations/useWastePantryItemBatch';

/**
 * Throwing out from one batch: the waste sheet opened on it, and its confirm.
 * All it holds throws the batch out whole; less is a waste drawn from it.
 */
export function useBatchWaste() {
  const { t } = useTranslation('pantry');
  const [wastingBatchId, setWastingBatchId] = useState<string | null>(null);
  const { wasteBatch } = useWastePantryItemBatch();
  const { recordUsage } = useRecordPantryUsage();

  // The sheet closes as the waste is sent; it resolves on the answer.
  const confirmBatchWaste = (
    batch: WastedBatch,
    { quantity, all, usageUnitId, estimate, ...details }: StatedWaste,
  ): Promise<SettleStatus> => {
    const settled = all
      ? wasteBatch(batch, details)
      : recordUsage({
          pantryItemId: batch.pantryItemId,
          quantity,
          usageUnitId,
          estimate,
          batchId: batch.id,
          usage: {
            purpose: 'WASTE',
            wasteReason: details.wasteReason,
            isComposted: details.isComposted,
            isRecycled: details.isRecycled,
            notes: details.notes || undefined,
          },
          fallback: t('errors.recordWasteFailedRetry'),
        });
    setWastingBatchId(null);
    return settled;
  };

  return { wastingBatchId, setWastingBatchId, confirmBatchWaste };
}
