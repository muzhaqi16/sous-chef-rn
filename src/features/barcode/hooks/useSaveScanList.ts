import { resolveIntakeDraft } from '#domain/intakeDraft';
import { contentsOf, type StockAmount } from '#domain/stockAmount';
import { AcquisitionMethod } from '#graphql/generated/schemaTypes';
import type { ScanAmount } from '#features/barcode/types';
import type { NewStackItem } from '#entities/pantryItem/domain/newPantryItem';
import type { StorageState } from '#entities/pantryItem/domain/pantryItem';
import { needsName } from '#features/pantry/domain/scanList';
import { usePantryIntake } from '#features/pantry/hooks/usePantryIntake';
import { useScanList } from '#features/pantry/hooks/useScanList';
import { useTranslation } from '#i18n';
import { Telemetry } from '#services/telemetry';
import { useReadListed, type ReadyProduct } from './useListedProduct';

/**
 * Packages always name their COUNT unit: left to the API, they land in the
 * item's tracking unit, which can be a measure, and a can becomes 3.4 cup.
 */
const stockAmountOf = (amount: ScanAmount): StockAmount | null =>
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

/**
 * The barcode's product record where the lookup found one, so the add stores
 * that pack's size, brand and barcode; else the item. One nobody knows is made
 * under the name typed for it, with its barcode, so the next scan finds it.
 */
const sourceOf = ({ row, item, name }: ReadyProduct): NewStackItem => {
  if (item?.variationId) return { variation: item.variationId };
  if (item) return { id: item.id };
  return {
    inline: { id: row.typed?.itemId, name, barcode: row.barcodes[0]?.value },
  };
};

/** What a save did, once it has left the list. */
export interface SavedScans {
  saved: number;
  /** Still in the list: what needs a name, or waits for a connection. */
  left: number;
  /** Resolves with how many the server refused, which are in the list again. */
  refused: Promise<number>;
}

/**
 * Saves a pantry's scan list, each row on its own, as bought. A row goes under
 * the id it has had since its first scan, so sending it again adds nothing
 * twice.
 */
export function useSaveScanList(pantryId: string | undefined) {
  const { t } = useTranslation('barcode');
  const list = useScanList(pantryId);
  const { addItem, heldUnitOf } = usePantryIntake(pantryId);
  const read = useReadListed(pantryId, heldUnitOf);

  const add = async (
    product: ReadyProduct,
    storageState: StorageState | null,
    quiet: boolean,
  ): Promise<boolean> => {
    const { row, item, name, amount } = product;
    const stockAmount = stockAmountOf(amount);
    if (!stockAmount) {
      list.settle(row.id, { reason: t('errors.invalidQuantity') });
      return false;
    }
    // A size goes only when the person gave one: one sent is kept as theirs, not
    // the record's. So does a date: with none, the server estimates one.
    const outcome = await addItem(
      name,
      {
        item: sourceOf(product),
        amount: stockAmount,
        measurementProfile: amount.packaged
          ? contentsOf(amount.contents).measurementProfile
          : undefined,
        expiresOn: row.expiresOn,
        ...(storageState && { storage: { storageState } }),
      },
      {
        id: row.id,
        quiet,
        local: {
          itemId: item?.id ?? row.typed?.itemId,
          unitId: amount.unitId,
          acquisitionMethod: AcquisitionMethod.BarcodeScan,
          expiresOn: row.expiresOn,
        },
      },
    );
    const refusal =
      outcome.status === 'rejected'
        ? { reason: outcome.reason, field: outcome.field }
        : null;
    list.settle(row.id, refusal);
    return !refusal;
  };

  return async (): Promise<SavedScans> => {
    const products = await Promise.all(list.rows.map(read));
    const ready = products.flatMap(product => product ?? []);
    const left = list.rows.length - ready.length;
    const packages = ready.reduce((sum, { row }) => sum + row.count, 0);
    if (ready.length > 0) {
      list.send(ready.map(({ row }) => row.id));
      Telemetry.trackEvent('scan_list_saved', {
        packages,
        corrected: ready.filter(({ row }) => row.isCorrected).length,
        unnamed: list.rows.filter(needsName).length,
      });
    }
    // A single product is told as any add is.
    const quiet = ready.length > 1 || left > 0;
    const landed = Promise.all(
      ready.map(product =>
        add(product, product.row.storageState ?? list.storageState, quiet),
      ),
    );
    return {
      saved: ready.length,
      left,
      refused: landed.then(all => all.filter(isIn => !isIn).length),
    };
  };
}
