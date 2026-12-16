import type { ScanAmount } from '#features/barcode/types';
import type { ScannedItem } from '#features/barcode/domain/scannedItem';
import { PIECE_SYMBOL, pieceUnitIn } from '#features/barcode/domain/pieceUnit';
import { AcquisitionMethod } from '#graphql/generated/schemaTypes';
import type { Unit } from '#domain/reference';
import type { UnitRef } from '#entities/shoppingList/domain/lineAdd';
import { useUnits } from '#entities/unit/unitData';
import { PIECE_REF } from '#entities/unit/domain/unit';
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
 * The unit a scan's list line counts in: the item's preferred unit, else a
 * piece, as the API counted a line that named none.
 */
const scannedListUnitOf = (
  item: ScannedItem,
  units: readonly Unit[] | null,
): { ref: UnitRef; id: string | null; symbol: string } => {
  const { preferredUnit } = item;
  if (preferredUnit) {
    const { id, symbol } = preferredUnit;
    return { ref: { id }, id, symbol };
  }
  const piece = pieceUnitIn(units ?? []);
  return piece
    ? { ref: { id: piece.id }, id: piece.id, symbol: piece.symbol }
    : { ref: PIECE_REF, id: null, symbol: PIECE_SYMBOL };
};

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
  const { t } = useTranslation();
  const { addItem } = usePantryIntake(pantryId);

  const { addRow } = useAddShoppingRows();
  const units = useUnits();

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
    const unit = scannedListUnitOf(item, units);
    const { id, outcome } = await addRow({
      listId: shoppingListId,
      row: {
        itemName: item.name,
        quantity: SCANNED_QUANTITY,
        itemId: item.id,
        unitId: unit.id,
        unitLabel: unit.symbol,
      },
      line: {
        item: scannedListItemRef(item),
        quantity: SCANNED_QUANTITY,
        unit: unit.ref,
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
