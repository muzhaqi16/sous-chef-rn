import type { CountRecorded } from '#entities/pantryItem/domain/countEntry';
import { useStockMessage } from '#features/catalog/hooks/useStockMessage';
import { useCountPantryItem } from '#features/pantry/offline/pantryData';

/** Records a count, what was just bought beyond the record with it, and says what it changed. */
export function useRecordCount() {
  const { countStock } = useCountPantryItem();
  const { tellChange } = useStockMessage();

  return async (
    pantryItemId: string,
    { count, found, bought }: CountRecorded,
    note?: string,
  ): Promise<void> => {
    const expiresOn = found.from === 'here' ? found.expiresOn : null;
    await tellChange(
      pantryItemId,
      bought
        ? { did: 'bought', stated: bought }
        : { did: 'counted', expiresOn },
      () => countStock(pantryItemId, { count, found, note }),
    );
  };
}
