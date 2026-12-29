import type { CountRecorded } from '#entities/pantryItem/domain/countEntry';
import { useStockMessage } from '#features/catalog/hooks/useStockMessage';
import { useCountPantryItem } from '#features/pantry/offline/pantryData';
import { usePantryRestock } from '#features/pantry/hooks/usePantryRestock';
import { usePreferredCurrency } from '#hooks/settings/useMoney';

/** Extra stock that was just bought, and what was paid for it where said. */
export type BoughtExtra = NonNullable<CountRecorded['bought']> & {
  /** In the account's currency, as the form shows it. */
  readonly paid?: number;
};

/** A count, which says what it changed unless `quiet`. */
function useTellingCount({ quiet }: { quiet: boolean }) {
  const { countStock } = useCountPantryItem();
  const { tellChange } = useStockMessage();
  return (
    pantryItemId: string,
    count: Parameters<typeof countStock>[1],
  ): Promise<unknown> => {
    const send = () => countStock(pantryItemId, count);
    return quiet
      ? send()
      : tellChange(
          pantryItemId,
          { did: 'counted', expiresOn: count.expiresOn },
          send,
        );
  };
}

/**
 * Restocks what a count found and someone just bought, as Bought more would:
 * the price may be unknown, and it is dated the day it is recorded.
 */
export function useRestockExtra({ quiet = false }: { quiet?: boolean } = {}) {
  const countStock = useTellingCount({ quiet });
  const { restock } = usePantryRestock(undefined);
  const currency = usePreferredCurrency();

  return async (
    pantryItemId: string,
    { amount, after, paid }: BoughtExtra,
  ): Promise<void> => {
    const { status } = await restock(pantryItemId, {
      amount: { measured: amount },
      totalCost:
        paid === undefined
          ? undefined
          : { amount: paid, currencyCode: currency },
      present: 'alert',
      quiet,
    });
    if (after && status === 'restocked') {
      await countStock(pantryItemId, { count: after, expiresOn: null });
    }
  };
}

/** Records a count: what was there first, then what was bought beyond it. */
export function useRecordCount() {
  const countStock = useTellingCount({ quiet: false });
  const restockExtra = useRestockExtra();

  return async (
    pantryItemId: string,
    { counted, bought }: CountRecorded,
    { note, paid }: { note?: string; paid?: number },
  ): Promise<void> => {
    if (counted) await countStock(pantryItemId, { ...counted, note });
    if (bought) await restockExtra(pantryItemId, { ...bought, paid });
  };
}
