import type { ScanAmount } from '#features/barcode/types';
import type { ScannedItem } from '#features/barcode/domain/scannedItem';
import { AcquisitionMethod } from '#graphql/generated/schemaTypes';
import { useAddShoppingRows } from '#features/shoppingList/hooks/useAddShoppingRows';
import {
  usePantryIntake,
  type AddPantryItemOutcome,
} from '#features/pantry/hooks/usePantryIntake';
import { refByIdOrName } from '#utils/refInput';
import { contentsOf, type StockAmount } from '#domain/stockAmount';
import { resolveIntakeDraft } from '#domain/intakeDraft';
import { useTranslation } from '#i18n';

/** A list line from a scan is one container: the per-container weight is separate. */
const SCANNED_QUANTITY = 1;

/**
 * A scan names the scanned barcode's product record when the lookup found one,
 * so the add stores that pack's size, brand and barcode; else the item.
 */
const scannedPantrySource = (item: ScannedItem) =>
  item.variationId ? { variation: item.variationId } : { id: item.id };
const scannedListItemRef = (item: ScannedItem) =>
  item.variationId ? { variation: item.variationId } : { itemId: item.id };

/**
 * Packages always name their COUNT unit: left to the API, they land in the
 * item's tracking unit, which can be a measure, and a can becomes 3.4 cup.
 */
const scannedAmountOf = (amount: ScanAmount): StockAmount | null =>
  resolveIntakeDraft({
    purchased: amount.packaged
      ? {
          intent: 'packages',
          quantity: amount.count,
          unitId: amount.unitId,
          packageSize: contentsOf(amount.contents).packageSize,
        }
      : {
          intent: 'measured',
          quantity: amount.quantity,
          unitId: amount.unitId,
        },
  }).amount;

const scannedProfileOf = (amount: ScanAmount) =>
  amount.packaged ? contentsOf(amount.contents).measurementProfile : undefined;

/** Whether the shopping-list row survived the create, and its id if it did. */
export type ScannedListOutcome =
  | { outcome: 'kept'; rowId: string }
  | { outcome: 'reverted'; rowId: null };

interface UseAddScannedItemArgs {
  pantryId: string | undefined;
  shoppingListId: string | undefined;
}

/**
 * Puts a scanned product into the pantry or onto a shopping list. Every write
 * lands in the cache before its mutation fires, so the row is there when the
 * destination comes into view and survives a create that queues offline.
 */
export function useAddScannedItem({
  pantryId,
  shoppingListId,
}: UseAddScannedItemArgs) {
  const { t } = useTranslation('barcode');
  const { addItem } = usePantryIntake(pantryId);

  const { addRow } = useAddShoppingRows();

  // A size goes only when the user gave one: one sent is kept as the user's,
  // not the record's. So does a date: with none, the server estimates one from
  // the shelf life. A refusal is the caller's to show, on the field it names.
  const addToPantry = async (
    item: ScannedItem,
    amount: ScanAmount,
    expiresOn: string | null = null,
  ): Promise<AddPantryItemOutcome> => {
    const resolved = scannedAmountOf(amount);
    if (!resolved)
      return {
        status: 'rejected',
        reason: t('errors.invalidQuantity'),
        field: 'amount',
      };
    return addItem(
      item.name,
      {
        item: scannedPantrySource(item),
        amount: resolved,
        measurementProfile: scannedProfileOf(amount),
        expiresOn: expiresOn ?? undefined,
      },
      {
        local: {
          itemId: item.id,
          unitId: amount.unitId,
          acquisitionMethod: AcquisitionMethod.BarcodeScan,
          expiresOn,
        },
        present: 'none',
      },
    );
  };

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

  return {
    addToPantry,
    addToShoppingList,
  };
}
