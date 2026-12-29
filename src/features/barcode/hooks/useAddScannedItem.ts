import type { ScannedItem } from '#features/barcode/domain/scannedItem';
import { useAddShoppingRows } from '#features/shoppingList/hooks/useAddShoppingRows';
import { refByIdOrName } from '#utils/refInput';
import { useTranslation } from '#i18n';

/** A list line from a scan is one container: the per-container weight is separate. */
const SCANNED_QUANTITY = 1;

/**
 * A scan names the scanned barcode's product record when the lookup found one,
 * so the line keeps that pack's size, brand and barcode; else the item.
 */
const scannedListItemRef = (item: ScannedItem) =>
  item.variationId ? { variation: item.variationId } : { itemId: item.id };

/** Whether the shopping-list row survived the create, and its id if it did. */
export type ScannedListOutcome =
  | { outcome: 'kept'; rowId: string }
  | { outcome: 'reverted'; rowId: null };

/**
 * Puts a scanned product onto a shopping list. The write lands in the cache
 * before its mutation fires, so the row is there when the list comes into view
 * and survives a create that queues offline.
 */
export function useAddScannedItem(shoppingListId: string | undefined) {
  const { t } = useTranslation('barcode');
  const { addRow } = useAddShoppingRows();

  const addToShoppingList = async (
    item: ScannedItem,
  ): Promise<ScannedListOutcome> => {
    if (!shoppingListId) return { outcome: 'reverted', rowId: null };
    // With no preferred unit the add names none, so the API counts the one in
    // the unit the item is sold in, else a piece, and the line shows it on landing.
    const { preferredUnit } = item;
    const { id, outcome } = await addRow({
      listId: shoppingListId,
      row: {
        itemName: item.name,
        quantity: SCANNED_QUANTITY,
        itemId: item.id,
        unitId: preferredUnit?.id ?? null,
        unitLabel: preferredUnit?.symbol ?? null,
        labels: { brand: item.brandName ?? undefined },
      },
      line: {
        item: scannedListItemRef(item),
        quantity: SCANNED_QUANTITY,
        unit: preferredUnit ? { id: preferredUnit.id } : undefined,
        // A record brings its own brand; one sent here would replace it.
        brand: item.variationId
          ? undefined
          : refByIdOrName(item.brandId, item.brandName),
      },
      fallback: t('errors.addItemFailed'),
    });
    return outcome === 'kept'
      ? { outcome, rowId: id }
      : { outcome, rowId: null };
  };

  return { addToShoppingList };
}
