/**
 * One WASTE record for a stack's expired stock: a batchless stack shows wasted
 * whole (SPOILED, `quantity` 0) until the server answers, a batched one on the
 * server's recompute.
 */

import type { DiscardExpiredInputs } from '#features/pantry/offline/localWrites';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { useTranslation } from '#i18n';
import { todayKey } from '#utils/dateUtils';
import { convertExpiredToWasteWrite } from '#features/pantry/offline/localWrites';

interface UseConvertExpiredToWasteOptions {
  onSuccess?: (wasted: { hasBatches: boolean }) => void;
}

export function useConvertExpiredToWaste({
  onSuccess,
}: UseConvertExpiredToWasteOptions = {}) {
  const { t } = useTranslation('pantry');
  const convert = useLocalWrite(convertExpiredToWasteWrite, {
    fallback: t('errors.discardExpiredFailed'),
  });

  const convertExpiredPantryItemToWaste = async (
    pantryItemId: string,
    { hasBatches }: { hasBatches: boolean },
  ): Promise<boolean> => {
    // Captured at the tap, so a replay judges the day the user saw.
    const today = todayKey();
    const inputs: DiscardExpiredInputs = {
      whole: !hasBatches,
      today,
      now: new Date().toISOString(),
    };
    const settled = await convert.send(
      {
        input: { id: pantryItemId, today },
      },
      inputs,
    );
    if (settled.status === 'failed') return false;
    onSuccess?.({ hasBatches });
    return true;
  };

  return { convertExpiredPantryItemToWaste };
}
