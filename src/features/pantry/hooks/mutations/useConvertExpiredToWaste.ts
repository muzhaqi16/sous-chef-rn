/**
 * One WASTE record for a stack's expired stock: a batchless stack shows wasted
 * whole (SPOILED, `quantity` 0) until the server answers, a batched one on the
 * server's recompute.
 */

import { useStockMessage } from '#features/catalog/hooks/useStockMessage';
import type { DiscardExpiredInputs } from '#features/pantry/offline/localWrites';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { useTranslation } from '#i18n';
import { todayKey } from '#utils/dateUtils';
import { convertExpiredToWasteWrite } from '#features/pantry/offline/localWrites';

export function useConvertExpiredToWaste() {
  const { t } = useTranslation('pantry');
  const convert = useLocalWrite(convertExpiredToWasteWrite, {
    fallback: t('errors.discardExpiredFailed'),
  });

  const { tellChange } = useStockMessage();

  const convertExpiredPantryItemToWaste = async (
    pantryItemId: string,
    { hasBatches }: { hasBatches: boolean },
  ): Promise<void> => {
    // Captured at the tap, so a replay judges the day the user saw.
    const today = todayKey();
    const inputs: DiscardExpiredInputs = {
      whole: !hasBatches,
      today,
      now: new Date().toISOString(),
    };
    await tellChange(pantryItemId, { did: 'threwOutExpired' }, () =>
      convert.send({ input: { id: pantryItemId, today } }, inputs),
    );
  };

  return { convertExpiredPantryItemToWaste };
}
