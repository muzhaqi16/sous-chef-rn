/**
 * Local-first: the batch shows as wasted, and its stack as that much less,
 * until the server answers.
 */

import type { SettleStatus } from '#apollo/utils/settleMutation';
import type { WasteBatchInputs } from '#features/pantry/offline/localWrites';
import { useWasteBatch } from '#features/pantry/offline/pantryData';
import type { WasteReason } from '#entities/pantryItem/domain/usage';
import { useTranslation } from '#i18n';

/** A batch thrown out whole. */
export interface WastedBatch {
  id: string;
  pantryItemId: string;
  /** What it holds, in its stack's tracking unit. */
  quantity: number;
}

/** Why it went, as the waste sheet states it. */
interface BatchWasteDetails {
  wasteReason: WasteReason;
  isComposted: boolean;
  isRecycled: boolean;
  notes: string;
}

export function useWastePantryItemBatch() {
  const { t } = useTranslation('pantry');
  const waste = useWasteBatch({ fallback: t('errors.wasteBatchFailed') });

  const wasteBatch = (
    batch: WastedBatch,
    { wasteReason, isComposted, isRecycled, notes }: BatchWasteDetails,
  ): Promise<SettleStatus> => {
    const inputs: WasteBatchInputs = {
      pantryItemId: batch.pantryItemId,
      held: batch.quantity,
      reason: wasteReason,
      now: new Date().toISOString(),
    };
    return waste.send(
      {
        batchId: batch.id,
        wasteReason,
        isComposted,
        isRecycled,
        notes: notes || undefined,
      },
      inputs,
    );
  };

  return { wasteBatch };
}
