/**
 * One WASTE record for a stack's expired stock: the packages past their date
 * show thrown out until the server answers, or the whole of a stack held in none.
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
  ): Promise<void> => {
    // Captured at the tap, so a replay judges the day the user saw.
    const today = todayKey();
    const inputs: DiscardExpiredInputs = {
      today,
      now: new Date().toISOString(),
    };
    await tellChange(pantryItemId, { did: 'threwOutExpired' }, () =>
      convert.send({ input: { id: pantryItemId, today } }, inputs),
    );
  };

  return { convertExpiredPantryItemToWaste };
}
